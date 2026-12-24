// The festive designs of the profile page, by the key the server uses (SeasonThemeService.Festive).
// To add one: draw its scene and decorations in this folder, add an entry here with the same slots (Plate is
// optional: drawn inside each of the page's containers; CoverDecor is told whether there is a cover picture), and add it
// to the server's Festive list and looks.jsx. Both also dress the whole system: WinterNight.jsx and Courtyard.jsx, chosen in
// App.jsx. Profile.jsx and Settings → Festive designs pick the design up from here.
import { Moon, Snowflake } from 'lucide-react'
import { CozyRoom } from './CozyRoom'
import { CozyCover, CozyFrame, CozyPlate, Wreath } from './ChristmasCozy'
import { WitchHat } from './WitchHat'
import { MajlisCover, MajlisFrame, MajlisRing, MajlisScene } from './Ramadan'

export const FESTIVES = {
  christmas: {
    key: 'christmas',
    title: 'Christmas',
    icon: Snowflake,
    description: 'An evening in a log cabin, in 3D: a crackling stone fireplace with stockings and candles, red curtains, windows onto a snowy night with shooting stars, and a Christmas tree that lights up when the page opens, with hundreds of twinkling lights, white and silver ornaments and gifts, reindeer made of fairy lights beside it, and warm cards with pine garlands, a wreath with a candle, brass bells and a red satin ribbon with holly. The sign-in page wears it too: a sleigh crosses the sky in its opening film.',
    Scene: CozyRoom,
    Plate: CozyPlate,
    Frame: CozyFrame,   // around the outside of the first card
    beside: 'festive-beside-tree',   // the scene has the Christmas tree on the right of wide screens: the page makes room for it
    CoverDecor: CozyCover,
    AvatarDecor: Wreath,
    eyebrow: "Season's greetings",
    greeting: (name) => `Warm wishes, ${name}`,
    glass: 'cozy-glass',
    cover: 'cozy-cover',
    ring: 'ring-[#142a1e]',
    avatarRoom: 'ml-3 mr-5 mb-6 sm:ml-5 sm:mr-9 sm:mb-8',   // room for the wreath
  },
  ramadan: {
    key: 'ramadan',
    title: 'Ramadan',
    icon: Moon,
    description: 'An evening in a majlis, in 3D: low sofas and cushions, red curtains, a tray with tea and dates, and windows onto a mosque under a crescent moon. When the page opens the brass lanterns come on one after another, and then flicker while the tea steams. Warm cards in sewn tent fabric and brass, with a crescent on the cover. The rest of the system gets a mosque courtyard at night, with lanterns, orange trees and a fountain. The sign-in page wears it too: a gold light flies past the lanterns and lights them in its opening film.',
    Scene: MajlisScene,
    Frame: MajlisFrame,
    CoverDecor: MajlisCover,
    AvatarDecor: MajlisRing,
    beside: 'rk-beside',
    eyebrow: 'رمضان كريم',
    eyebrowClass: 'font-sans text-base tracking-normal',
    greeting: (name) => `Ramadan Kareem, ${name}`,
    wish: 'Wishing you a blessed month',
    glass: 'rk-glass',
    cover: 'rk-cover',
    ring: 'ring-transparent',
    avatarRoom: 'ml-3 mr-5 mb-6 sm:ml-5 sm:mr-9 sm:mb-8',   // room for the brass star
  },
  // three looks, and each person picks theirs (looks.jsx: STYLES). It sets out the first card itself (Hero, instead of the cover
  // and picture slots), and all of it downloads only when it is shown
  halloween: {
    key: 'halloween',
    title: 'Halloween',
    icon: WitchHat,
    description: 'An enchanted portrait in a wizarding world, in 3D. Everyone picks one of three for themselves: Book of spells (a forest clearing with carved pumpkins, a crystal ball and an open book), Castle road (lamps, floating candles and a castle under a big moon) or Moonlit lake (a jetty with lanterns over violet water). When the profile opens, smoke clears and a wand lights the pumpkins one by one. The rest of the system gets the same world as a still picture. The sign-in page is the castle road for everyone: its lights come on as a witch flies over it in the opening film.',
    load: () => import('./halloween/profile'),
    beside: 'hw-wrap',
    glass: 'hw-card hw-in',
  },
}

export const FESTIVE_LIST = Object.values(FESTIVES)
