// Content > Library: every kind of saved content, one place. A kind is picked with ?type=, and anything unknown opens the first one (posts).
export const LIBRARY_KINDS = [
  { key: 'posts', label: 'Posts', note: 'Draft, approve, schedule and publish' },
  { key: 'hooks', label: 'Hooks', note: 'Opening lines' },
  { key: 'captions', label: 'Captions', note: 'Platform-ready captions' },
  { key: 'scripts', label: 'Scripts', note: 'Scene-by-scene scripts' },
  { key: 'carousels', label: 'Carousels', note: 'Multi-frame posts' },
  { key: 'videos', label: 'Videos', note: 'Slideshow videos' },
  { key: 'images', label: 'Images', note: 'Product creatives' },
  { key: 'batches', label: 'Batches', note: 'Weeks of posts made at once' },
  { key: 'past-posts', label: 'Past posts', note: 'Posts made outside this app' },
];

export const libraryKind = (type) => {
  const t = Array.isArray(type) ? type[0] : type;
  return LIBRARY_KINDS.find((k) => k.key === t) || LIBRARY_KINDS[0];
};

export const libraryHref = (key) => `/content/library?type=${key}`;
