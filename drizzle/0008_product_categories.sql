-- The categories of the old shop. Nothing can be sold without one.
INSERT INTO product_categories (id, name) VALUES
  (1, 'Shampoing'), (2, 'Après-shampoing'), (3, 'Soin'), (4, 'Accessoires'), (5, 'Extensions'),
  (6, 'Outils'), (7, 'Autre')
ON CONFLICT DO NOTHING;
