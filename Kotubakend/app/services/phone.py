import re


_STRIP_CHARS = re.compile(r"[\s\-\(\)\.]+")


def normalize_indian_phone(raw: str | None) -> str | None:
    """Normalize valid Indian mobile numbers to E.164 '+91XXXXXXXXXX', or return None."""
    if not isinstance(raw, str):
        return None
    cleaned = _STRIP_CHARS.sub("", raw.strip())
    if not cleaned:
        return None

    if cleaned.startswith("+91"):
        digits = cleaned[3:]
    elif cleaned.startswith("0091") and len(cleaned) == 14:
        digits = cleaned[4:]
    elif cleaned.startswith("91") and len(cleaned) == 12:
        digits = cleaned[2:]
    elif cleaned.startswith("0") and len(cleaned) == 11:
        digits = cleaned[1:]
    else:
        digits = cleaned

    if len(digits) == 10 and digits.isdigit() and digits[0] in {"6", "7", "8", "9"}:
        return f"+91{digits}"
    return None
