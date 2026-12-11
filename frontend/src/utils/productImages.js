// Product pictures chosen in the form are uploaded AFTER the product is saved (a variant needs its own id to receive a picture). These helpers decide which picture
// goes to which saved variant, so the form and the saved product always line up. Pure functions (no network), unit-tested.

export const MAX_PRODUCT_IMAGES = 8;
export const MAX_IMAGE_MB = 8;
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

// Why a chosen file can't be used, or '' when it can.
export const imageProblem = (file) => {
  if (!file) return '';
  if (!IMAGE_TYPES.includes(file.type)) return 'Use a PNG, JPG or WebP picture.';
  if (file.size > MAX_IMAGE_MB * 1024 * 1024) return `That picture is over ${MAX_IMAGE_MB} MB.`;
  return '';
};

// The form's variant rows -> what is sent to the server (the picture itself is sent separately, once the variant exists).
// A row whose picture was removed sends '' so the server clears it; a row with a new file waits for the upload and keeps no old address.
export const variantPayload = (rows) =>
  rows
    .filter((v) => String(v.name || '').trim())
    .map((v) => ({
      ...(v.id ? { id: v.id } : {}),
      name: v.name,
      price: v.price === '' || v.price == null ? null : Number(v.price),
      inventory: v.inventory === '' || v.inventory == null ? null : Number(v.inventory),
      imageUrl: v.imageFile ? '' : v.imageUrl || '',
      imageFile: v.imageFile || null,
    }));

// After saving: which uploaded file belongs to which saved variant.
//   sent       - the variants sent to the server (variantPayload result, same order)
//   beforeIds  - ids the product's variants had before this save ([] for a new product)
//   saved      - the product's variants as the server returned them, ordered by id
// A variant that already had an id keeps it; new ones take the new ids in order (the server creates them in the order sent).
export const planVariantUploads = (sent, beforeIds, saved) => {
  const known = new Set(beforeIds);
  const fresh = (saved || []).filter((v) => !known.has(v.id)).map((v) => v.id).sort((a, b) => a - b);
  let next = 0;
  const out = [];
  for (const v of sent) {
    const id = v.id || fresh[next++];
    if (v.imageFile && id) out.push({ variantId: id, file: v.imageFile });
  }
  return out;
};

// The server never sees imageFile.
export const withoutFiles = (variants) => variants.map(({ imageFile, ...rest }) => rest); // eslint-disable-line no-unused-vars
