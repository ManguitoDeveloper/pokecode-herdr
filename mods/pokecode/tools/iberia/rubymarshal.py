import struct

MAJOR = 4
MINOR = 8
MAX_DEPTH = 256
STRING_ENCODINGS = ("utf-8", "latin-1")


class MarshalError(ValueError):
    pass


class RObject:
    def __init__(self, cls, ivars):
        self.cls = cls
        self.ivars = ivars

    def get(self, name, default=None):
        return self.ivars.get("@" + name, default)


class UserData:
    def __init__(self, cls, payload):
        self.cls = cls
        self.payload = payload


class Table:
    def __init__(self, dims, sizes, values):
        self.dims = dims
        self.sizes = sizes
        self.values = values

    @property
    def shape(self):
        return tuple(self.sizes[: self.dims])

    def at(self, x, y=0, z=0):
        xs, ys, zs = self.sizes
        if not (0 <= x < xs and 0 <= y < ys and 0 <= z < zs):
            raise IndexError((x, y, z))
        return self.values[x + y * xs + z * xs * ys]


class Symbol(str):
    pass


def decode_table(payload):
    if len(payload) < 20:
        raise MarshalError("table header truncated")
    dims, xs, ys, zs, count = struct.unpack_from("<5i", payload, 0)
    if min(xs, ys, zs, count) < 0 or xs * ys * zs != count or not 1 <= dims <= 3:
        raise MarshalError(f"table header inconsistent {(dims, xs, ys, zs, count)}")
    if len(payload) != 20 + 2 * count:
        raise MarshalError("table payload size mismatch")
    values = list(struct.unpack_from(f"<{count}h", payload, 20))
    return Table(dims, (xs, ys, zs), values)


USER_DECODERS = {"Table": decode_table}


class Reader:
    def __init__(self, data):
        self.data = data
        self.pos = 0
        self.symbols = []
        self.objects = []
        self.depth = 0
        self.simple = {0x30: None, 0x54: True, 0x46: False}
        self.handlers = {
            0x69: self.fixnum_value,
            0x6C: self.bignum,
            0x66: self.float,
            0x22: self.string,
            0x3A: self.symbol_value,
            0x3B: self.symlink_value,
            0x5B: self.array,
            0x7B: self.hash,
            0x7D: self.hash_default,
            0x6F: self.object,
            0x49: self.ivar,
            0x75: self.user_defined,
            0x55: self.user_marshal,
            0x40: self.link,
            0x65: self.extended,
            0x43: self.user_class,
            0x53: self.struct_value,
            0x2F: self.regexp,
            0x63: self.named,
            0x6D: self.named,
            0x4D: self.named,
        }

    def need(self, count):
        if count < 0 or self.pos + count > len(self.data):
            raise MarshalError(f"truncated at {self.pos}")

    def byte(self):
        self.need(1)
        value = self.data[self.pos]
        self.pos += 1
        return value

    def take(self, count):
        self.need(count)
        chunk = self.data[self.pos : self.pos + count]
        self.pos += count
        return chunk

    def long(self):
        first = self.byte()
        if first > 127:
            first -= 256
        if first == 0:
            return 0
        if 4 < first < 128:
            return first - 5
        if -129 < first < -4:
            return first + 5
        size = abs(first)
        value = int.from_bytes(self.take(size), "little")
        return value - (1 << (8 * size)) if first < 0 else value

    def count(self, per_item=1):
        value = self.long()
        if value < 0 or value * per_item > len(self.data) - self.pos:
            raise MarshalError(f"implausible count {value} at {self.pos}")
        return value

    def raw(self):
        return self.take(self.count())

    def decode(self, chunk):
        for encoding in STRING_ENCODINGS[:-1]:
            try:
                return chunk.decode(encoding)
            except UnicodeDecodeError:
                continue
        return chunk.decode(STRING_ENCODINGS[-1])

    def symbol(self):
        marker = self.byte()
        if marker == 0x3A:
            name = Symbol(self.decode(self.raw()))
            self.symbols.append(name)
            return name
        if marker == 0x3B:
            return self.symlink()
        raise MarshalError(f"symbol expected, got {marker:#x} at {self.pos - 1}")

    def symlink(self):
        index = self.long()
        if not 0 <= index < len(self.symbols):
            raise MarshalError(f"symlink {index} out of range")
        return self.symbols[index]

    def register(self, value):
        self.objects.append(value)
        return len(self.objects) - 1

    def value(self):
        self.depth += 1
        if self.depth > MAX_DEPTH:
            raise MarshalError("nesting too deep")
        marker = self.byte()
        if marker in self.simple:
            result = self.simple[marker]
        elif marker in self.handlers:
            result = self.handlers[marker](marker)
        else:
            raise MarshalError(f"unsupported type {marker:#x} at {self.pos - 1}")
        self.depth -= 1
        return result

    def fixnum_value(self, marker):
        return self.long()

    def symbol_value(self, marker):
        self.pos -= 1
        return self.symbol()

    def symlink_value(self, marker):
        return self.symlink()

    def bignum(self, marker):
        sign = self.byte()
        chunk = self.take(self.count(2) * 2)
        magnitude = int.from_bytes(chunk, "little")
        result = -magnitude if sign == 0x2D else magnitude
        self.register(result)
        return result

    def float(self, marker):
        text = self.raw().split(b"\0", 1)[0].decode("ascii", "replace")
        names = {"inf": float("inf"), "-inf": float("-inf"), "nan": float("nan")}
        try:
            result = names[text] if text in names else float(text)
        except ValueError as error:
            raise MarshalError(f"bad float {text!r}") from error
        self.register(result)
        return result

    def string(self, marker):
        result = self.decode(self.raw())
        self.register(result)
        return result

    def array(self, marker):
        result = []
        self.register(result)
        for _ in range(self.count()):
            result.append(self.value())
        return result

    def pairs(self, into):
        for _ in range(self.count(2)):
            key = self.value()
            into[id(key) if isinstance(key, (list, dict)) else key] = self.value()
        return into

    def hash(self, marker):
        result = {}
        self.register(result)
        return self.pairs(result)

    def hash_default(self, marker):
        result = {}
        self.register(result)
        self.pairs(result)
        self.value()
        return result

    def object(self, marker):
        cls = self.symbol()
        result = RObject(cls, {})
        self.register(result)
        for _ in range(self.count(2)):
            name = self.symbol()
            result.ivars[name] = self.value()
        return result

    def ivar(self, marker):
        inner = self.value()
        for _ in range(self.count(2)):
            self.symbol()
            self.value()
        return inner

    def user_defined(self, marker):
        cls = self.symbol()
        payload = self.raw()
        decoder = USER_DECODERS.get(cls)
        result = decoder(payload) if decoder else UserData(cls, payload)
        self.register(result)
        return result

    def user_marshal(self, marker):
        cls = self.symbol()
        slot = self.register(None)
        result = UserData(cls, self.value())
        self.objects[slot] = result
        return result

    def link(self, marker):
        index = self.long()
        if not 0 <= index < len(self.objects):
            raise MarshalError(f"link {index} out of range")
        return self.objects[index]

    def extended(self, marker):
        self.symbol()
        return self.value()

    def user_class(self, marker):
        self.symbol()
        return self.value()

    def struct_value(self, marker):
        cls = self.symbol()
        result = RObject(cls, {})
        self.register(result)
        for _ in range(self.count(2)):
            name = self.symbol()
            result.ivars["@" + name] = self.value()
        return result

    def regexp(self, marker):
        source = self.decode(self.raw())
        self.byte()
        self.register(source)
        return source

    def named(self, marker):
        result = self.decode(self.raw())
        self.register(result)
        return result


def loads(data):
    data = bytes(data)
    if len(data) < 2 or data[0] != MAJOR or data[1] > MINOR:
        raise MarshalError("not a marshal 4.x stream")
    reader = Reader(data)
    reader.pos = 2
    result = reader.value()
    if reader.pos != len(data):
        raise MarshalError(f"{len(data) - reader.pos} trailing bytes")
    return result


def load_file(path):
    with open(path, "rb") as handle:
        return loads(handle.read())
