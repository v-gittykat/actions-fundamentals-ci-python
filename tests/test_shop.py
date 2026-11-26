import unittest

from shop import shipping_cents, subtotal_cents


class ShopTests(unittest.TestCase):
    def test_subtotal_for_multiple_items(self):
        self.assertEqual(subtotal_cents(3, 250), 750)

    def test_subtotal_for_empty_cart(self):
        self.assertEqual(subtotal_cents(0, 250), 0)

    def test_shipping_for_nonempty_cart(self):
        self.assertEqual(shipping_cents(1), 500)
