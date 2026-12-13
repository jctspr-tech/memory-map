// A synthetic 1x1 PNG, without EXIF, people, user media, or redistribution needs.
export const photoBytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64');
export const photo = { name: 'e2e-pixel.png', mimeType: 'image/png', buffer: photoBytes };
