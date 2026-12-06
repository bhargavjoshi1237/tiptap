---
'@tiptap/react': patch
---

Fix `useEditor` handing effects an editor that was already destroyed when the first commit or its effects are slow, such as in a `React.lazy` component inside `Suspense`.
