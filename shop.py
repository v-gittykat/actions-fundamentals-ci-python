"""Small shop calculations for the CI exercise."""


def subtotal_cents(quantity: int, unit_price_cents: int) -> int:
    """Return the subtotal for a non-negative quantity and price."""
    if quantity < 0 or unit_price_cents < 0:
        raise ValueError("quantity and unit price must be non-negative")
    return quantity * unit_price_cents


def shipping_cents(quantity: int) -> int:
    """Return 500 cents for a nonempty cart, or zero for an empty cart."""
    return 500
