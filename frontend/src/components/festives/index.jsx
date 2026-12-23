// The festive designs of the profile page, by the key the server uses (SeasonThemeService.Festive).
// To add one: draw its scene and decorations in this folder, add an entry here with the same slots (Plate is
// optional: drawn inside each of the page's containers), and add it
// to the server's Festive list. Profile.jsx and Settings → Festive designs pick it up from here.
import { Moon, Snowflake } from 'lucide-react'
import { CozyRoom } from './CozyRoom'
import { CozyCover, CozyFrame, CozyPlate, Wreath } from './ChristmasCozy'
import { Crescent, Lantern3D, LightString, RamadanScene } from './Ramadan'

export const FESTIVES = {
  christmas: {
    key: 'christmas',
    title: 'Christmas',
    icon: Snowflake,
    description: 'An evening in a log cabin, in 3D: a crackling stone fireplace with stockings and candles, red curtains, windows onto a snowy night with shooting stars, and a Christmas tree that lights up when the page opens, with hundreds of twinkling lights, white and silver ornaments and gifts, reindeer made of fairy lights beside it, and warm cards with pine garlands, a wreath with a candle, brass bells and a red satin ribbon with holly.',
    Scene: CozyRoom,
    Plate: CozyPlate,
    Frame: CozyFrame,   // around the outside of the first card
    tree: true,   // the scene has the Christmas tree on the right of wide screens: the page makes room for it
    CoverDecor: CozyCover,
    AvatarDecor: Wreath,
    eyebrow: "Season's greetings",
    greeting: (name) => `Warm wishes, ${name}`,
    glass: 'cozy-glass',
    cover: 'cozy-cover',
    ring: 'ring-[#142a1e]',
    avatarRoom: 'ml-3 mr-5 mb-6 sm:ml-5 sm:mr-9 sm:mb-8',   // room for the wreath
    switchIcon: 'text-red-300',
  },
  ramadan: {
    key: 'ramadan',
    title: 'Ramadan',
    icon: Moon,
    description: 'A Ramadan night through carved arches in 3D: crescent moon, domes and minarets, turning lanterns, rugs and candles.',
    Scene: RamadanScene,
    Topper: () => <LightString className="absolute inset-x-0 top-0 z-20 h-10" count={24} />,
    CoverDecor: () => <>
      <Lantern3D className="left-[6%] top-0 z-10" chain={26} size={30} />
      <Lantern3D className="left-[14%] top-0 z-10" chain={8} size={22} delay={-1.6} />
      <Lantern3D className="right-[8%] top-0 z-10" chain={34} size={32} delay={-0.7} />
      <Lantern3D className="right-[17%] top-0 z-10" chain={12} size={22} delay={-2.4} />
    </>,
    AvatarDecor: () => <Crescent className="absolute -right-3 -top-3 w-11 drop-shadow-[0_0_10px_rgba(255,210,120,.7)]" />,
    eyebrow: 'رمضان كريم',
    eyebrowClass: 'font-sans text-base tracking-normal',
    greeting: (name) => `Ramadan Kareem, ${name}`,
    wish: 'Wishing you a blessed month',
    glass: 'ramadan-glass',
    cover: 'bg-gradient-to-br from-[#2a1452] via-[#6a2c74] to-[#d6774f]',
    ring: 'ring-amber-300/80 shadow-[0_0_30px_rgba(255,190,110,.5)]',
    switchIcon: 'text-amber-200',
  },
}

export const FESTIVE_LIST = Object.values(FESTIVES)
