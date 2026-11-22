// The global "Create" shortcut as plain data. It is a way INTO the major workflows (Create content, Create campaign), never a second way to do them: every entry is a
// link to the page that already does the work, and none of the small generators (hook, caption, script) is offered here.
export const QUICK_CREATE = [
  { key: 'content', label: 'Content', hint: 'A social post, ready to review', href: '/content/create?type=post' },
  { key: 'carousel', label: 'Carousel', hint: 'Designed slides, one story', href: '/content/create?type=carousel' },
  { key: 'video', label: 'Video', hint: 'A short slideshow-style video', href: '/content/create?type=video' },
  { key: 'campaign', label: 'Ad campaign', hint: 'Meta or Google, you approve first', href: '/ads/create' },
];

// The shortcut is always there, on every page inside the app, so starting something new is one click away wherever the person is (Inbox and Analytics included).
// It takes the section only so a caller can still ask; no section hides it.
export const showQuickCreate = () => true;

// "/content/create?type=carousel" opens the flow already past the first question. Anything else is ignored and the person is simply asked.
const TYPES = ['post', 'carousel', 'video'];
export const typeFromQuery = (value) => { const v = Array.isArray(value) ? value[0] : value; return TYPES.includes(v) ? v : null; };
