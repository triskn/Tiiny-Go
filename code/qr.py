import qrcode


def qr_svg(value):
    q = qrcode.QRCode(border=4, error_correction=qrcode.constants.ERROR_CORRECT_M)
    q.add_data(value)
    q.make(fit=True)
    grid = q.get_matrix()
    n = len(grid)
    commands = "".join(
        f"M{x},{y}h1v1h-1z" for y, row in enumerate(grid) for x, bit in enumerate(row) if bit
    )
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{n * 8}" height="{n * 8}" '
        f'viewBox="0 0 {n} {n}" shape-rendering="crispEdges">'
        f'<rect width="{n}" height="{n}" fill="white"/><path d="{commands}"/></svg>'
    ).encode()
