/**
 * How each caller's lines are to be said. ElevenLabs takes a direction in square brackets and does not
 * read it aloud. Kept out of src/ because the game never needs it: only the recorder does.
 * For each stranger: [when they call, when you answer, a good fix, a near miss].
 */
import { STRANGERS } from '../../src/callers.ts';
import { CHATTER, NEAR } from '../../src/voiceparts.ts';
import { WATCH_TROUBLE } from '../../src/story.ts';

const HOW: Record<string, [string, string, string, string]> = {
  Monsoon: ['frightened, breathless, shouting over wind', 'disbelief, close to tears', 'overjoyed, shouting', 'desperate, shouting'],
  Tamarind: ['elderly, cheerful, a little sheepish', 'charmed, conspiratorial', 'casual, pretending to be fine', 'cheerful, sheepish'],
  Firefly: ['exasperated, dry, amused', 'dry, mock serious', 'excited, hissing a warning', 'excited, organising people'],
  Lantern: ['tense, exhausted, joking to stay calm', 'grateful, tired', 'huge relief, tender', 'urgent, tense'],
  Sandpiper: ['panicking, breathless', 'panicking, out of breath', 'overjoyed, breathless', 'desperate, pleading'],
  Kingfisher: ['weary, wry, voice hoarse from silence', 'quiet wonder', 'amazed, laughing softly', 'tired but determined'],
  'Paper Boat': ['nervous, talking too fast, embarrassed', 'anxious, hopeful', 'awestruck, thrilled', 'nervous, embarrassed'],
  Cardamom: ['worried, apologetic, out of his depth', 'earnest, scribbling notes', 'proud, relieved', 'anxious, hopeful'],
  Petrel: ['terrified, coughing, breathless', 'shaky, holding on', 'sobbing with relief', 'screaming at a plane, desperate'],
  'Second Wind': ['whispering, urgent, trying not to laugh', 'whispering', 'bright, covering up a lie', 'panicked whisper'],
  Heron: ['gruff, worried, keeping his voice down', 'gruff, amused', 'laughing, delighted', 'hopeful, calling out'],
  Saffron: ['crisp, mortified, dignified', 'impressed despite herself', 'warm, delighted, crisp', 'stern teacher, amused'],
  Driftwood: ['cheerful, overconfident', 'flustered, fumbling', 'triumphant, laughing', 'excited, frustrated'],
  Jasmine: ['panicking, talking very fast', 'flustered, out of breath', 'laughing and crying with relief', 'frantic, impatient'],
  Barnacle: ['deadpan, embarrassed', 'deadpan', 'delighted, booming', 'patient, sarcastic'],
  Starling: ['dreamy, unrepentant', 'whispering, thrilled', 'hushed, amused', 'quiet, concentrating'],
  Marlin: ['competitive, out of breath, cocky', 'cocky, hopeful', 'ecstatic, boasting', 'rueful, hurried'],
  Pearl: ['panicking, incredulous', 'exasperated panic', 'overjoyed, laughing at herself', 'frantic, shouting'],
  Chilika: ['brisk, worried, in charge', 'brisk, dry', 'triumphant, brisk', 'rallying a group, excited'],
  Mango: ['nervous, dreading trouble', 'conspiratorial, worried', 'overjoyed, then dread', 'doubtful, tired'],
  Osprey: ['terrified, barely breathing, hushed', 'tense, snapping, then sorry', 'shaking with relief', 'terrified whisper'],
  Coconut: ['elderly, bored, friendly', 'wistful, friendly', 'delighted to be useful', 'interested, expert'],
  Juniper: ['mortified, small voice', 'mortified', 'relieved, embarrassed', 'indignant, shouting'],
  Lotus: ['gentle, sad, smiling', 'fond, wistful', 'tearful, smiling', 'gentle, patient'],
  Plover: ['fed up, military, deadpan', 'deadpan, weary', 'gleeful, formal', 'weary, deadpan'],
  Seagull: ['terrified for her brother, crying', 'begging', 'furious with relief, half laughing', 'frantic, torn'],
  Nutmeg: ['whispering, guilty', 'anxious whisper', 'bright, lying badly', 'whispering, dread'],
  Konkan: ['exhausted, at the end of his patience', 'weary, resigned', 'relieved, resigned', 'dry, weary'],
  Dolphin: ['strained patience, tired teacher', 'losing control of a class', 'cheerful, then stern', 'giving permission, excited'],
  Reef: ['icy calm, annoyed', 'annoyed, proud', 'quietly furious, relieved', 'annoyed, sarcastic'],
  Cinnamon: ['panicking, racing against time', 'breathless, urgent', 'ecstatic, disbelieving', 'confused, pleading'],
  Turtle: ['elderly, serene, amused', 'serene, teasing', 'moved, laughing', 'unhurried, content'],
  Kite: ['sheepish, windswept, shouting a little', 'sheepish', 'thrilled, shouting', 'indignant, shouting'],
  Nilgiri: ['bemused, practical', 'cheerful, practical', 'triumphant, cheeky', 'indignant, amused'],
  Anchovy: ['awed, tired, elderly fisherman', 'hushed, hopeful', 'moved, quiet awe', 'resigned, amused'],
  Tern: ['alarmed, dizzy, realising', 'exasperated, dizzy', 'delighted, amazed', 'frustrated, shouting'],
  Sparrow: ['gruff, wet, proud', 'gentle, gruff', 'brisk, relieved', 'disappointed, insistent'],
  'Compass Rose': ['theatrical, rattled, amused at herself', 'delighted, taking notes', 'awestruck', 'theatrical disappointment'],
  Moonfish: ['sheepish, fond', 'whispering, fond', 'laughing, relieved', 'whispering, torn'],
  Ginger: ['elderly, commanding, proud', 'approving, stern', 'grumbling, fond', 'indignant, then sheepish'],
};

const how = new Map<string, string>();
for (const s of STRANGERS) {
  const h = HOW[s.call];
  if (!h) throw new Error(`No directions for ${s.call}: add them to tools/voices/directions.ts`);
  [s.trouble, s.reply, s.heard.fix, s.heard.near].forEach((text, i) => how.set(text, h[i]));
}
// Open water's two callers.
for (const t of WATCH_TROUBLE) if (!how.has(t)) how.set(t, 'frightened, urgent, over wind');
for (const t of Object.values(NEAR)) how.set(t, 'overjoyed, shouting');
for (const [voice, t] of CHATTER) if (voice.startsWith('caller')) how.set(t, 'relaxed, chatting on the radio');

/** The direction for a caller's line; the short pieces a clue is joined from have none, so that they match. */
export const howToSay = (text: string) => how.get(text);
