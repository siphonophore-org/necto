// images.ts
// Tells pictures from other files, and one kind of picture from another.

const TYPES: Record<string, string> = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', jpe: 'image/jpeg', jfif: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp',
    svg: 'image/svg+xml', jxl: 'image/jxl', heic: 'image/heic', heif: 'image/heif', tif: 'image/tiff', tiff: 'image/tiff', jp2: 'image/jp2'
};

// typeOf
// Names a picture's type from its file name, or answers with nothing for another file.
export function typeOf(name: string): string | null {
    return TYPES[/\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? ''] ?? null;
}

// typeIn
// Names a picture's type from its first bytes, which are right when its name is not.
export function typeIn(bytes: Uint8Array): string | null {
    const text = String.fromCharCode(...bytes.subarray(0, 16));
    if (text.startsWith('\xff\xd8\xff')) return 'image/jpeg';
    if (text.startsWith('\x89PNG')) return 'image/png';
    if (text.startsWith('GIF8')) return 'image/gif';
    if (text.startsWith('RIFF') && text.slice(8, 12) === 'WEBP') return 'image/webp';
    if (text.startsWith('BM')) return 'image/bmp';
    if (text.startsWith('\xff\x0a') || text.slice(4, 8) === 'JXL ') return 'image/jxl';
    if (text.startsWith('II*\0') || text.startsWith('MM\0*')) return 'image/tiff';
    if (text.slice(4, 8) !== 'ftyp') return null;
    return /avi[fs]/.test(text.slice(8, 12)) ? 'image/avif' : /^(hei|hev|mif)/.test(text.slice(8, 12)) ? 'image/heic' : null;
}
