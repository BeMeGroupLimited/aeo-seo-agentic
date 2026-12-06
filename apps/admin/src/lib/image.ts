/**
 * Turn a picked image into a site icon: centre-cropped to a square, scaled to 128px and
 * re-encoded as PNG, so what is stored is small, square and never an SVG (which can carry
 * scripts). Returns a data URL the profile can hold inline.
 */
export async function toIconDataUrl(file: File, size = 128): Promise<string> {
	if (!file.type.startsWith("image/")) throw new Error("Choose an image file (PNG, JPEG, WebP or SVG).");
	const bitmap = await createImageBitmap(file).catch(() => {
		throw new Error("That image couldn't be read. Try a PNG or JPEG.");
	});
	const side = Math.min(bitmap.width, bitmap.height);
	const canvas = document.createElement("canvas");
	canvas.width = size;
	canvas.height = size;
	const ctx = canvas.getContext("2d");
	if (!ctx) throw new Error("This browser can't resize images.");
	ctx.imageSmoothingQuality = "high";
	ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
	bitmap.close();
	return canvas.toDataURL("image/png");
}
