import struct
from collections import namedtuple

Obj = namedtuple("Obj", "name ivars")
User = namedtuple("User", "name data")
Table = namedtuple("Table", "dims xsize ysize zsize values")

LONG_BYTES = {1: 1, 2: 2, 3: 3, 4: 4}


class Reader:
    def __init__(self, data):
        if data[:2] != b"\x04\x08":
            raise ValueError("not marshal 4.8 data")
        self.data = data
        self.pos = 2
        self.symbols = []
        self.objects = []

    def byte(self):
        value = self.data[self.pos]
        self.pos += 1
        return value

    def take(self, n):
        chunk = self.data[self.pos : self.pos + n]
        if len(chunk) != n:
            raise ValueError("truncated marshal data")
        self.pos += n
        return chunk

    def long(self):
        c = self.byte()
        c = c - 256 if c > 127 else c
        if c == 0:
            return 0
        if 4 < c < 128:
            return c - 5
        if -129 < c < -4:
            return c + 5
        size = abs(c)
        if size > 4:
            raise ValueError("bad length byte")
        raw = int.from_bytes(self.take(size), "little")
        return raw if c > 0 else raw - (1 << (8 * size))

    def symbol(self):
        text = self.take(self.long()).decode("utf-8", "replace")
        self.symbols.append(text)
        return text

    def remember(self, value):
        self.objects.append(value)
        return len(self.objects) - 1

    def ivars(self):
        out = {}
        for _ in range(self.long()):
            key = self.value()
            out[key] = self.value()
        return out

    def value(self):
        kind = chr(self.byte())
        handler = KINDS.get(kind)
        if handler is None:
            raise ValueError(f"unsupported marshal type {kind!r}")
        return handler(self)


def read_symbol(r):
    return r.symbol()


def read_symlink(r):
    return r.symbols[r.long()]


def read_link(r):
    return r.objects[r.long()]


def read_string(r):
    value = r.take(r.long())
    r.remember(value)
    return value


def read_float(r):
    value = float(r.take(r.long()).decode("ascii"))
    r.remember(value)
    return value


def read_array(r):
    items = []
    r.remember(items)
    items.extend(r.value() for _ in range(r.long()))
    return items


def read_hash(r):
    out = {}
    r.remember(out)
    for _ in range(r.long()):
        key = r.value()
        out[key] = r.value()
    return out


def read_wrapped(r):
    inner = r.value()
    r.ivars()
    return inner


def read_object(r):
    name = r.value()
    slot = r.remember(None)
    obj = Obj(name, {})
    r.objects[slot] = obj
    for _ in range(r.long()):
        key = r.value()
        obj.ivars[key] = r.value()
    return obj


def read_user(r):
    name = r.value()
    user = User(name, r.take(r.long()))
    r.remember(user)
    return user


KINDS = {
    "0": lambda r: None,
    "T": lambda r: True,
    "F": lambda r: False,
    "i": lambda r: r.long(),
    ":": read_symbol,
    ";": read_symlink,
    "@": read_link,
    '"': read_string,
    "f": read_float,
    "[": read_array,
    "{": read_hash,
    "I": read_wrapped,
    "o": read_object,
    "u": read_user,
}


def load(data):
    return Reader(data).value()


def table(user):
    if user.name != "Table":
        raise ValueError(f"not a Table: {user.name}")
    dims, xs, ys, zs, count = struct.unpack_from("<5i", user.data)
    values = struct.unpack_from(f"<{count}h", user.data, 20)
    if xs * ys * zs != count:
        raise ValueError("table size mismatch")
    return Table(dims, xs, ys, zs, list(values))
