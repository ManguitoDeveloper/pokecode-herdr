from PIL import Image, ImageDraw

from common import BUILD, DIRECTIONS

BACKDROP = (88, 140, 72, 255)
LABEL = (255, 255, 255, 255)
PER_SHEET = 6
GAP = 8
LABEL_HEIGHT = 14
TRAINER_ORDER = (0, 6, 2, 4)


def load(path):
    return Image.open(path).convert("RGBA")


def strip(draw_target, images, labels, top):
    left = GAP
    height = max(image.height for image in images)
    draw = ImageDraw.Draw(draw_target)
    for image, label in zip(images, labels):
        draw_target.alpha_composite(image, (left, top + LABEL_HEIGHT))
        draw.text((left, top), label, fill=LABEL)
        left += max(image.width, 8 * len(label)) + GAP
    return top + LABEL_HEIGHT + height + GAP


def sheet(rows):
    width = max(GAP + sum(max(image.width, 8 * len(label)) + GAP for image, label in zip(images, labels)) for images, labels in rows)
    height = GAP + sum(LABEL_HEIGHT + max(image.height for image in images) + GAP for images, _ in rows)
    canvas = Image.new("RGBA", (width, height), BACKDROP)
    top = GAP
    for images, labels in rows:
        top = strip(canvas, images, labels, top)
    return canvas


def render(sprites, manifest, configured, config):
    BUILD.mkdir(parents=True, exist_ok=True)
    defaults = [(kind, spec["id"]) for kind, spec in configured.items() if spec["id"] in manifest["species"]]
    written = []
    for index in range(0, len(defaults), PER_SHEET):
        rows = []
        for kind, ident in defaults[index : index + PER_SHEET]:
            rows.append(([load(sprites / ident / f"still-{d}.png") for d in range(DIRECTIONS)], [f"{kind} {d}" if d == 0 else str(d) for d in range(DIRECTIONS)]))
        path = BUILD / f"contact-defaults-{index // PER_SHEET + 1}.png"
        sheet(rows).save(path)
        written.append(path)
    trainer = ([load(sprites / "trainer" / f"still-{d}.png") for d in TRAINER_ORDER], [f"trainer {d}" for d in TRAINER_ORDER])
    roles = list(config["icons"]["ui"])
    ui = ([load(sprites / "icons" / f"{role}.png") for role in roles], roles)
    boxes = ([load(sprites / ident / "icon.png") for _, ident in defaults], [kind[:9] for kind, _ in defaults])
    path = BUILD / "contact-ui.png"
    sheet([trainer, ui, boxes]).save(path)
    written.append(path)
    print("contact sheets", *[str(path) for path in written])
