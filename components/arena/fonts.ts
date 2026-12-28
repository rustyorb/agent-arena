import {
  Archivo, Averia_Serif_Libre, Barlow_Condensed, Courier_Prime, Familjen_Grotesk,
  Grenze, Literata, Martian_Mono, Recursive, Schibsted_Grotesk, Zilla_Slab,
} from 'next/font/google'

// Stage: one typeface per voice, handed out in cast order
const literata = Literata({ subsets: ['latin'], variable: '--voice-0' })
const familjen = Familjen_Grotesk({ subsets: ['latin'], variable: '--voice-1' })
const zilla = Zilla_Slab({ subsets: ['latin'], weight: ['500', '600'], variable: '--voice-2' })
const averia = Averia_Serif_Libre({ subsets: ['latin'], weight: ['400'], variable: '--voice-3' })
const courier = Courier_Prime({ subsets: ['latin'], weight: ['400'], variable: '--voice-4', preload: false })
const barlow = Barlow_Condensed({ subsets: ['latin'], weight: ['500'], variable: '--voice-5', preload: false })
const grenze = Grenze({ subsets: ['latin'], weight: ['400'], variable: '--voice-6', preload: false })
const recursive = Recursive({ subsets: ['latin'], variable: '--voice-7', preload: false })
export const VOICE_COUNT = 8

// Tracks and Wall
const schibsted = Schibsted_Grotesk({ subsets: ['latin'], variable: '--font-tracks' })
const archivo = Archivo({ subsets: ['latin'], axes: ['wdth'], variable: '--font-wall' })
const martian = Martian_Mono({ subsets: ['latin'], variable: '--font-wall-data' })

export const arenaFonts = [
  literata, familjen, zilla, averia, courier, barlow, grenze, recursive, schibsted, archivo, martian,
].map((f) => f.variable).join(' ')
