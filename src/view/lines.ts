import { hash } from '../math.ts'
import type { Person, Visitor, World } from '../sim/types.ts'

export type Moment = 'call' | 'doubt' | 'flee' | 'thanks' | 'plea' | 'unmasked'

interface Voice {
  name: string
  call: readonly string[]
  thanks: string
}

const VOICES: Readonly<Record<Person, Voice>> = {
  nurse: { name: 'Nurse', call: ['Hold the doors, please!', 'Is anyone hurt in there?'], thanks: 'Thank you. Go.' },
  clerk: { name: 'Clerk', call: ['Wait! One more!', 'Oh, thank God it works.'], thanks: 'I owe you one.' },
  elder: { name: 'Old man', call: ['Wait for me, son.', 'Forty years I have lived here.'], thanks: 'Bless you.' },
  guard: { name: 'Guard', call: ['Security. Hold that car.', 'This floor is clear.'], thanks: 'Good. Keep moving.' },
  hoodie: { name: 'Student', call: ['Hey! Wait up!', 'Is it safe down there?'], thanks: "Okay. Okay. I'm okay." },
  courier: { name: 'Courier', call: ['Hold it! Hold it!', 'I only came to drop this off.'], thanks: 'Never again.' },
  lady: { name: 'Tenant', call: ['Please, wait for me.', 'Is there room for one more?'], thanks: "You're a saint." },
  worker: { name: 'Builder', call: ['Hold on, my leg is bad.', 'The stairs are flooded.'], thanks: 'Cheers, mate.' },
}

const SHARED: Readonly<Record<Exclude<Moment, 'call' | 'thanks'>, readonly string[]>> = {
  doubt: ['Did you hear that?', 'What was that?', 'Is someone behind me?'],
  flee: ['Hold the door!', "It's right behind me!", 'Wait! Please, wait!'],
  plea: ['No! Open the door!', 'What are you doing?', "Please! Don't leave me!"],
  unmasked: ['Let me in.', 'Come closer.', 'I only want a ride.'],
}

interface Line {
  who: string
  text: string
  wrong: boolean
}

export function lineFor(world: World, visitor: Visitor, moment: Moment): Line | null {
  if (visitor.cast === 'stalker') return null
  const voice = VOICES[visitor.cast]
  const pick = (options: readonly string[]): string =>
    options[Math.floor(hash(world.index * 7 + visitor.id, world.seed % 997) * options.length)]
  if (moment === 'unmasked') return { who: '', text: pick(SHARED.unmasked), wrong: true }
  if (moment === 'thanks') return { who: voice.name, text: voice.thanks, wrong: false }
  return { who: voice.name, text: pick(moment === 'call' ? voice.call : SHARED[moment]), wrong: false }
}

export function greeting(world: World, visitor: Visitor): Moment | null {
  if (visitor.state !== 'walking' || visitor.cast === 'stalker' || visitor !== world.visitors[0]) return null
  if (visitor.running) return visitor.age > 0.3 ? 'flee' : null
  if (visitor.pause > 0) return visitor.paused > 0 ? 'doubt' : null
  return visitor.age > 1.3 ? 'call' : null
}

export function speaksOnReveal(visitor: Visitor): boolean {
  return visitor.tell === 'twist' || visitor.tell === 'neck' || visitor.tell === 'stretch' || visitor.tell === 'eyes'
}
