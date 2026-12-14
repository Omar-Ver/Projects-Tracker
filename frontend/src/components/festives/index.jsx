// The festive designs of the profile page, by the key the server uses (SeasonThemeService.Festive).
// To add one: draw its scene and decorations in this folder, add an entry here with the same slots (Plate is
// optional: drawn inside each of the page's containers), and add it
// to the server's Festive list. Profile.jsx and Settings → Festive designs pick it up from here.
import { Moon, Snowflake } from 'lucide-react'
import { FestiveScene, FrozenPlate, Garland, Holly, Ornament } from '../Festive'
import { Crescent, Lantern3D, LightString, RamadanScene } from './Ramadan'

export const FESTIVES = {
  christmas: {
    key: 'christmas',
    title: 'Christmas',
    icon: Snowflake,
    description: 'A deep blue winter night in 3D: snow and ice crystals falling at every depth, blue and gold lights, shooting stars, a Christmas tree in 3D that lights up when the page opens, with hundreds of twinkling lights, white and silver ornaments and gifts, reindeer made of fairy lights beside it, and frozen crystal panels with snow and icicles.',
    Scene: FestiveScene,
    Plate: FrozenPlate,
    tree: true,   // the scene has the Christmas tree on the right of wide screens: the page makes room for it
    Topper: () => <Garland className="absolute inset-x-0 top-0 z-20" count={22} />,
    CoverDecor: () => <>
      <Ornament color="#2f6fe0" className="left-[8%] top-0 z-10" thread={34} size={30} />
      <Ornament color="#e0b04a" className="left-[16%] top-0 z-10" thread={18} size={22} delay={-1.5} />
      <Ornament color="#9cc9ff" className="right-[10%] top-0 z-10" thread={40} size={34} delay={-0.8} />
      <Ornament color="#c9283a" className="right-[19%] top-0 z-10" thread={22} size={24} delay={-2.2} />
    </>,
    AvatarDecor: () => <Holly className="absolute -right-4 -top-3 w-14 drop-shadow" />,
    eyebrow: "Season's greetings",
    greeting: (name) => `Warm wishes, ${name}`,
    glass: 'festive-glass',
    cover: 'bg-gradient-to-br from-[#04122e] via-[#0c3672] to-[#3d7fd0]',
    ring: 'ring-sky-100/90 shadow-[0_0_34px_rgba(140,200,255,.6)]',
    switchIcon: 'text-sky-200',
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
