"""Synthetic image decoding and re-encoding probe, not production upload code."""
import io, json, warnings
from PIL import Image, ImageFile, PngImagePlugin, __version__

MAX_BYTES = 5 * 1024 * 1024
MAX_PIXELS = 4_000_000
MIME = {'PNG': 'image/png', 'JPEG': 'image/jpeg'}


def sanitize(raw, mime, mode='closed'):
    if mode != 'synthetic-only' or type(raw) is not bytes or not 0 < len(raw) <= MAX_BYTES or mime not in MIME.values():
        return None
    try:
        with warnings.catch_warnings():
            warnings.simplefilter('error', Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(raw), formats=['PNG', 'JPEG']) as image:
                if MIME.get(image.format) != mime or image.width * image.height > MAX_PIXELS or getattr(image, 'n_frames', 1) != 1:
                    return None
                image.verify()
            with Image.open(io.BytesIO(raw), formats=['PNG', 'JPEG']) as image:
                image.load()
                # Create a new image to avoid carrying original metadata.
                clean = Image.new('RGB', image.size)
                clean.paste(image.convert('RGB'))
                output = io.BytesIO()
                clean.save(output, format='PNG')
                result = output.getvalue()
                return result if len(result) <= MAX_BYTES else None
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError, Image.DecompressionBombWarning):
        return None


def run():
    checks = []
    def check(name, value):
        assert value, name
        checks.append(name)
    def encoded(fmt, size=(32, 24), **kw):
        buf = io.BytesIO()
        Image.new('RGB', size, (12, 34, 56)).save(buf, format=fmt, **kw)
        return buf.getvalue()
    assert not ImageFile.LOAD_TRUNCATED_IMAGES
    pnginfo = PngImagePlugin.PngInfo()
    pnginfo.add_text('Comment', 'synthetic metadata marker')
    png = encoded('PNG', pnginfo=pnginfo)
    jpeg = encoded('JPEG')
    f = lambda raw, mime: sanitize(raw, mime, 'synthetic-only')
    check('default closed', sanitize(png, 'image/png') is None)
    check('production closed', sanitize(png, 'image/png', 'production') is None)
    check('PNG accepted', f(png, 'image/png') is not None)
    check('JPEG accepted', f(jpeg, 'image/jpeg') is not None)
    check('MIME mismatch denied', f(png, 'image/jpeg') is None)
    check('SVG denied', f(b'<svg/>', 'image/svg+xml') is None)
    check('non-image denied', f(b'not an image', 'image/png') is None)
    check('empty denied', f(b'', 'image/png') is None)
    check('oversize denied', f(b'x' * (MAX_BYTES + 1), 'image/png') is None)
    check('truncated PNG denied', f(png[:24], 'image/png') is None)
    check('pixel limit enforced', f(encoded('PNG', (2001, 2000)), 'image/png') is None)
    check('PNG metadata stripped', b'synthetic metadata marker' not in f(png, 'image/png'))
    with Image.open(io.BytesIO(f(jpeg, 'image/jpeg'))) as im:
        check('normalized PNG output', im.format == 'PNG' and im.size == (32, 24))
    with Image.open(io.BytesIO(f(png, 'image/png'))) as im:
        check('pixels preserved for synthetic PNG', im.getpixel((0, 0)) == (12, 34, 56))
        check('output metadata empty', not im.info)
    check('appended marker not copied', b'synthetic trailer' not in f(png + b'synthetic trailer', 'image/png'))
    print(json.dumps({'passed': len(checks), 'checks': checks, 'pillow': __version__}))


if __name__ == '__main__':
    run()
