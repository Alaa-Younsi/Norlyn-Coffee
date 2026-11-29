-- Delivery prices from the ECOTRACK fee sheet the client sent (Nov 29 2026):
-- home ("Tarif") and stop desk ("Tarif stop desk") for the 58 wilayas of
-- Loi 19-12, every one served, so every one active.
--
-- The 11 wilayas of Loi 26-06 (59–69, migration 0014) are not on the sheet:
-- ECOTRACK still files them under the wilaya they were split from, so they
-- take that wilaya's new price (same rule as 0014).
--
-- These are what the CUSTOMER pays at checkout (place_order reads this
-- table). Each row stays editable in Admin → Frais de livraison, and
-- "Importer les tarifs ECOTRACK" there re-reads the live grid.

update delivery_prices d
set home_price = v.home, office_price = v.desk, active = true
from (values
  ( 1, 'Adrar',                 1650,  850),
  ( 2, 'Chlef',                  700,  450),
  ( 3, 'Laghouat',               850,  450),
  ( 4, 'Oum El Bouaghi',         850,  450),
  ( 5, 'Batna',                  850,  450),
  ( 6, 'Béjaïa',                 850,  450),
  ( 7, 'Biskra',                 850,  650),
  ( 8, 'Béchar',                1200,  650),
  ( 9, 'Blida',                  650,  400),
  (10, 'Bouira',                 650,  450),
  (11, 'Tamanrasset',           1800, 1000),
  (12, 'Tébessa',                850,  450),
  (13, 'Tlemcen',                850,  450),
  (14, 'Tiaret',                 850,  450),
  (15, 'Tizi Ouzou',             650,  450),
  (16, 'Alger',                  450,  300),
  (17, 'Djelfa',                 850,  450),
  (18, 'Jijel',                  850,  450),
  (19, 'Sétif',                  850,  450),
  (20, 'Saïda',                  850,  450),
  (21, 'Skikda',                 850,  450),
  (22, 'Sidi Bel Abbès',         850,  450),
  (23, 'Annaba',                 850,  450),
  (24, 'Guelma',                 850,  450),
  (25, 'Constantine',            850,  450),
  (26, 'Médéa',                  650,  450),
  (27, 'Mostaganem',             850,  450),
  (28, 'M''Sila',                850,  450),
  (29, 'Mascara',                850,  450),
  (30, 'Ouargla',               1000,  500),
  (31, 'Oran',                   850,  450),
  (32, 'El Bayadh',              850,  450),
  (33, 'Illizi',                1700,  850),
  (34, 'Bordj Bou Arreridj',     650,  450),
  (35, 'Boumerdès',              650,  400),
  (36, 'El Tarf',                850,  550),
  (37, 'Tindouf',               1650,  800),
  (38, 'Tissemsilt',             850,  450),
  (39, 'El Oued',                950,  600),
  (40, 'Khenchela',              850,  450),
  (41, 'Souk Ahras',             850,  450),
  (42, 'Tipaza',                 650,  450),
  (43, 'Mila',                   850,  450),
  (44, 'Aïn Defla',              650,  450),
  (45, 'Naâma',                  950,  500),
  (46, 'Aïn Témouchent',         850,  450),
  (47, 'Ghardaïa',               950,  650),
  (48, 'Relizane',               850,  450),
  (49, 'Timimoun',              1650,  850),
  (50, 'Bordj Badji Mokhtar',   1600,  800),
  (51, 'Ouled Djellal',          950,  450),
  (52, 'Béni Abbès',            1300,  650),
  (53, 'In Salah',              1650,  850),
  (54, 'In Guezzam',            1500,  750),
  (55, 'Touggourt',              950,  500),
  (56, 'Djanet',                2000, 1000),
  (57, 'El M''Ghair',            950,  500),
  (58, 'El Meniaa',              950,  500)
) as v(code, wilaya, home, desk)
where d.wilaya = v.wilaya;

update delivery_prices d
set home_price = p.home_price, office_price = p.office_price, active = p.active
from (values
  ('Aflou', 'Laghouat'), ('Barika', 'Batna'), ('El Kantara', 'Biskra'),
  ('Bir El Ater', 'Tébessa'), ('El Aricha', 'Tlemcen'), ('Ksar Chellala', 'Tiaret'),
  ('Aïn Oussera', 'Djelfa'), ('Messaad', 'Djelfa'), ('Ksar El Boukhari', 'Médéa'),
  ('Bou Saâda', 'M''Sila'), ('El Abiodh Sidi Cheikh', 'El Bayadh')
) as m(wilaya, parent)
join delivery_prices p on p.wilaya = m.parent
where d.wilaya = m.wilaya;
