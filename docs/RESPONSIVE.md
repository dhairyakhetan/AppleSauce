# Responsive sheet

One page. Read it before changing layout; change it in the same pull request when a rule changes.
Written 22 Dec 2026 from measurements at 320, 360, 390, 768, 1024, 1280, 1440 and 1920.

| Question | Answer |
|---|---|
| Who, on what | Parents and students on Android phones first. Checkers on phones and laptops. HODs and admins on laptops. |
| Direction | Phone first: the plain class is the phone, `sm:` / `md:` / `lg:` add to it. |
| Breakpoints | Tailwind's own: 640, 768, 1024, 1280. In px on purpose, so hand-written CSS and Tailwind classes switch at the same moment. A hand-written `max-width` ends at `.98` (639.98px), never on the same number as the `min-width` beside it. |
| What changes at 1024 | Bottom bar becomes the top bar; filters move from a sheet to a side column; the contact panel moves beside the teacher. |
| Full height | `min-h-screen` and `h-screen` mean `100dvh` with a `100vh` fallback (set once, in `tailwind.config.ts`). Never write a bare `100vh`. |
| Bottom of the phone | Anything fixed to the bottom adds `env(safe-area-inset-bottom)` and clears the 84px bottom bar. The one contact button must be on the first screen of a teacher's page. |
| Touch | 44px hit area. A smaller drawing is fine if its hit area is widened. Inputs are 16px or larger, or iPhones zoom in. |
| Text | No half-pixel sizes. Nothing is cut off without a way to read the rest. Text that carries meaning is 4.5:1 or better. |
| Nothing moves | The footer is not drawn until the page above it exists. Skeletons are the size of what replaces them. Target for layout shift: under 0.1. |
| Short screens | `short-landscape:` is a phone held sideways: nothing full-width is pinned over the content. `tiny:` (300px tall or less) is a laptop at 400% zoom: the top bar scrolls away and the bottom bar is hidden. |
| Photos | A teacher photo is never shown wider than about 450px, so uploads are saved at 900px, about 200 kB. |
| Sideways | The page never scrolls sideways from 320 up. Shelves scroll inside themselves. |

**Left alone on purpose**

- `interactive-widget=resizes-content` is not set: it would lift the fixed bottom bar above the Android keyboard and
  over the field being typed in.
- Range syntax (`width >= 640px`) is not used: iPhones older than iOS 16.4 drop the whole rule.

**Not checked by any script, only on a real device:** iPhone safe areas, the Android keyboard, foldables, VoiceOver
and TalkBack.
