-- Camping/leisure gear now belongs to "Šport a kemping" (SPORT).
UPDATE "Item" SET "category" = 'SPORT' WHERE "category" = 'LEISURE';
