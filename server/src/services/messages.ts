/* Chat between renter and owner of one rental request, with price offers (like on Vinted):
 * either party offers a price for the whole rental while the request is PENDING; the other party
 * accepts or declines. An accepted offer replaces the rental price; Ochrana prenájmu, platform fee
 * and the total are recalculated. A new offer withdraws the previous pending one. */
import type { Prisma, RentalRequest, User } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { notify } from './notifications.js';
import { loadRentalForParty, partyRole } from './rentals.js';
import { getSettings } from './settings.js';
import { calculatePlatformFee, emptyRiskSignals } from './pricing.js';
import { getProtectionProvider } from './protection/index.js';
import { formatEurSk } from '../lib/money.js';
import { displayName } from '../lib/serialize.js';

type Tx = Prisma.TransactionClient;

/** Chat is closed once a request was rejected or cancelled. */
const CLOSED: RentalRequest['status'][] = ['REJECTED', 'CANCELLED'];

/** Lowest offer: 30 % of the list price (and at least 0,50 €); highest: the list price. */
export const offerBounds = (rental: Pick<RentalRequest, 'rentalPriceCents' | 'listRentalPriceCents'>) => {
  const list = rental.listRentalPriceCents ?? rental.rentalPriceCents;
  return { min: Math.max(50, Math.ceil((list * 0.3) / 10) * 10), max: list };
};

export const createOffer = async (tx: Tx, rental: RentalRequest, authorId: string, offerCents: number, body?: string | null) => {
  if (rental.status !== 'PENDING') throw conflict('Cenu sa dá navrhnúť len kým žiadosť čaká na potvrdenie.');
  const { min, max } = offerBounds(rental);
  if (offerCents < min || offerCents > max) {
    throw badRequest(`Navrhni cenu od ${formatEurSk(min)} do ${formatEurSk(max)}.`, [
      { path: 'offerPrice', message: `Cena musí byť od ${formatEurSk(min)} do ${formatEurSk(max)}.` },
    ]);
  }
  await tx.message.updateMany({ where: { rentalRequestId: rental.id, offerStatus: 'PENDING' }, data: { offerStatus: 'WITHDRAWN' } });
  return tx.message.create({
    data: { rentalRequestId: rental.id, authorId, body: body ?? null, offerCents, offerStatus: 'PENDING' },
  });
};

const serialize = (m: { id: string; authorId: string; body: string | null; offerCents: number | null; offerStatus: string | null; createdAt: Date; readAt: Date | null }) => ({
  id: m.id,
  authorId: m.authorId,
  body: m.body,
  offerCents: m.offerCents,
  offerStatus: m.offerStatus,
  createdAt: m.createdAt,
  readAt: m.readAt,
});

export const listMessages = async (user: User, rentalId: string) => {
  const { rental } = await loadRentalForParty(rentalId, user);
  const role = partyRole(rental, user.id);
  if (role) {
    await prisma.message.updateMany({ where: { rentalRequestId: rental.id, authorId: { not: user.id }, readAt: null }, data: { readAt: new Date() } });
  }
  const messages = await prisma.message.findMany({ where: { rentalRequestId: rental.id }, orderBy: { createdAt: 'asc' } });
  return { messages: messages.map(serialize), offerBounds: offerBounds(rental), canOffer: Boolean(role) && rental.status === 'PENDING', canWrite: Boolean(role) && !CLOSED.includes(rental.status) };
};

export const sendMessage = async (user: User, rentalId: string, input: { body?: string | null; offerCents?: number | null }) => {
  const { rental } = await loadRentalForParty(rentalId, user);
  const role = partyRole(rental, user.id);
  if (!role) throw forbidden('Písať môžu len strany prenájmu.');
  if (CLOSED.includes(rental.status)) throw conflict('Táto žiadosť je uzavretá.');
  const body = input.body?.trim() || null;
  if (!body && input.offerCents == null) throw badRequest('Napíš správu.');
  const counterpart = role === 'OWNER' ? rental.renterId : rental.ownerId;
  const item = await prisma.item.findUniqueOrThrow({ where: { id: rental.itemId }, select: { title: true } });
  return prisma.$transaction(async (tx) => {
    const msg =
      input.offerCents != null
        ? await createOffer(tx, rental, user.id, input.offerCents, body)
        : await tx.message.create({ data: { rentalRequestId: rental.id, authorId: user.id, body } });
    await notify(
      counterpart,
      {
        type: input.offerCents != null ? 'PRICE_OFFER' : 'MESSAGE',
        title: input.offerCents != null ? `${displayName(user)} navrhuje cenu ${formatEurSk(input.offerCents)}: ${item.title}` : `Nová správa od ${displayName(user)}: ${item.title}`,
        body: body ?? undefined,
        link: `/requests/${rental.id}`,
      },
      tx,
    );
    return serialize(msg);
  });
};

/** Accept / decline (counterparty) or withdraw (author) a pending offer. */
export const respondToOffer = async (user: User, rentalId: string, messageId: string, action: 'ACCEPT' | 'DECLINE' | 'WITHDRAW') => {
  const { rental } = await loadRentalForParty(rentalId, user);
  const role = partyRole(rental, user.id);
  if (!role) throw forbidden('Na ponuku môžu reagovať len strany prenájmu.');
  const offer = await prisma.message.findFirst({ where: { id: messageId, rentalRequestId: rental.id } });
  if (!offer || offer.offerCents == null) throw notFound('Ponuka sa nenašla.');
  if (offer.offerStatus !== 'PENDING' || rental.status !== 'PENDING') throw conflict('Táto ponuka už nie je aktuálna.');
  const own = offer.authorId === user.id;
  if (action === 'WITHDRAW' ? !own : own) throw forbidden(own ? 'Na vlastnú ponuku nemôžeš odpovedať.' : 'Stiahnuť môže len autor ponuky.');
  const counterpart = role === 'OWNER' ? rental.renterId : rental.ownerId;
  const link = `/requests/${rental.id}`;

  return prisma.$transaction(async (tx) => {
    const locked = await tx.message.updateMany({
      where: { id: offer.id, offerStatus: 'PENDING' },
      data: { offerStatus: action === 'ACCEPT' ? 'ACCEPTED' : action === 'DECLINE' ? 'DECLINED' : 'WITHDRAWN' },
    });
    if (locked.count === 0) throw conflict('Táto ponuka už nie je aktuálna.');
    if (action !== 'ACCEPT') {
      if (action === 'DECLINE') await notify(counterpart, { type: 'PRICE_OFFER_DECLINED', title: `Ponuka ${formatEurSk(offer.offerCents!)} bola odmietnutá`, link }, tx);
      return tx.rentalRequest.findUniqueOrThrow({ where: { id: rental.id } });
    }
    // New rental price → recalculate Ochrana prenájmu, platform fee and total (delivery fee unchanged).
    const item = await tx.item.findUniqueOrThrow({ where: { id: rental.itemId } });
    const rentalPriceCents = offer.offerCents!;
    const protection = await getProtectionProvider().getQuote({
      rentalPriceCents,
      replacementValueCents: item.replacementValueCents,
      category: item.category,
      duration: rental.rentalMode === 'HOURLY' ? { mode: 'HOURLY', minutes: rental.durationMinutes ?? 60 } : { mode: 'DAILY', days: rental.durationDays ?? 1 },
      riskSignals: emptyRiskSignals,
    });
    const protectionFeeCents = rental.protectionFeeCents > 0 ? protection.feeCents : 0;
    const platformFeeCents = calculatePlatformFee(rentalPriceCents, await getSettings());
    const res = await tx.rentalRequest.updateMany({
      where: { id: rental.id, status: 'PENDING' },
      data: {
        listRentalPriceCents: rental.listRentalPriceCents ?? rental.rentalPriceCents,
        rentalPriceCents,
        protectionFeeCents,
        platformFeeCents,
        totalCents: rentalPriceCents + protectionFeeCents + platformFeeCents + rental.deliveryFeeCents,
      },
    });
    if (res.count === 0) throw conflict('Žiadosť bola medzitým zmenená. Obnov stránku.');
    await notify(counterpart, { type: 'PRICE_OFFER_ACCEPTED', title: `Cena ${formatEurSk(rentalPriceCents)} bola prijatá: ${item.title}`, link }, tx);
    return tx.rentalRequest.findUniqueOrThrow({ where: { id: rental.id } });
  });
};

/** Unread chat messages for a user across all their rentals. */
export const unreadMessageCount = (userId: string) =>
  prisma.message.count({
    where: { readAt: null, authorId: { not: userId }, rentalRequest: { OR: [{ ownerId: userId }, { renterId: userId }] } },
  });
