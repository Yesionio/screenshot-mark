// All document coordinates are in original image pixels.
export function screenToImage(x, y, scale, offsetX = 0, offsetY = 0) {
    return {x: (x - offsetX) / scale, y: (y - offsetY) / scale};
}

export function constrainedEndpoint(x1, y1, x2, y2, constrain) {
    if (!constrain)
        return {x: x2, y: y2};
    const size = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1));
    return {x: x1 + (x2 < x1 ? -size : size),
        y: y1 + (y2 < y1 ? -size : size)};
}

export function selectionBounds(op, width, height) {
    const x = Math.max(0, Math.floor(Math.min(op.x1, op.x2)));
    const y = Math.max(0, Math.floor(Math.min(op.y1, op.y2)));
    const right = Math.min(width, Math.ceil(Math.max(op.x1, op.x2)));
    const bottom = Math.min(height, Math.ceil(Math.max(op.y1, op.y2)));
    return {x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y)};
}
