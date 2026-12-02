import type { Chapter } from './story';

/**
 * The person on the other end, chapter by chapter: what is running out for them (the clock is shown
 * as this), what they say while you work, what they say the moment your position reaches them, and
 * the headline of what happened. Merged into each chapter by buildUniverse, under anything the
 * chapter sets itself. Keyed by case id and chapter number.
 *
 * Every line here is recorded (tools/voices/lines.ts finds them), in the voice of whoever speaks
 * first in the chapter. Keep them short, in character, and free of anything the clues have not said.
 * Leave a line out where silence is the story: a caller whose radio has just died says nothing.
 * `land` is only heard when the player marks land and the caller is over water.
 */
type Talk = Partial<Pick<Chapter, 'stake' | 'onTheLine' | 'heard' | 'headline'>>;

export const TALK: Record<string, Talk> = {
  // ----------------------------------------------------------------- Hornbill: Meera
  'kestrel:2': {
    onTheLine: {
      plotted: ['The light is going fast. Talk to me!', 'One line and a sunset. Is that really enough?'],
      idle: 'Hello? Night shift? It is getting dark down there very quickly!',
      hurry: 'The sun is gone. I am flying into the black now!',
    },
    heard: { fix: 'South for the river. Yes. I can do that!', near: 'South. All right. I will look for anything that shines!', lost: 'If you say so. Turning now. I hope you are right!' },
    headline: { fix: 'She found the river', near: 'She found the river, eventually', lost: 'A night on a dry lakebed' },
  },
  'kestrel:3': {
    onTheLine: {
      plotted: ['Sand, sand, and more sand. Are you getting anywhere?', 'Whatever you are doing down there, keep doing it!'],
      idle: 'Night shift? I can do arithmetic too, you know. Just not while I am flying!',
      hurry: 'The fuel gauge and I are no longer on speaking terms!',
    },
    heard: { fix: 'Muscat? Then I have fuel to spare. Turning for it now!', near: 'That is roughly where I thought. Roughly will do!', lost: 'That does not feel right. But I have nothing better. Going!' },
    headline: { fix: 'She made Muscat', near: 'She made Muscat, a little late', lost: 'An hour of fuel, gone' },
  },
  'kestrel:4': {
    onTheLine: {
      plotted: ['Still nothing but haze. Tell me you are close!', 'I am flying circles over my own shadow. Hurry, please!'],
      idle: 'Night shift? I gave you the sun. Was that not enough?',
      land: 'Land? I wish! There is nothing below me but water!',
      hurry: 'The fuel light has come on. It is a very bright light!',
    },
    heard: { fix: 'South-east for Mumbai. I can practically see it!', near: 'South-east for India. India is hard to miss. Going!', lost: 'That is a lot of empty sea you are sending me into. All right!' },
    headline: { fix: 'Straight to Mumbai', near: 'She found the coast', lost: 'Into Mumbai on the fuel light' },
  },
  'kestrel:5': {
    onTheLine: {
      plotted: ['The lightning is getting closer! Have you got me?', 'Three stations and none of them agree! Which one do I believe?'],
      idle: 'Night shift! Are you still there? I cannot hear you over this!',
      land: 'Land? There is only black water and lightning down there!',
      hurry: 'The storm is closing in on both sides! I need it now!',
    },
    heard: { fix: 'West. Out over the water. Going!', near: 'West it is. Hold on, little plane!', lost: 'Into that? If you are sure. Here I go!' },
    headline: { fix: 'Out of the storm', near: 'Through the edge of the storm', lost: 'Straight through the storm' },
  },
  // Her radio dies as she goes in: nothing while you work. If they find her, it is her handheld you hear.
  'kestrel:6': {
    heard: { fix: 'I see you! I see you! I am right here, in the water!', near: 'Over here! Over here! I am lighting another flare!' },
    headline: { fix: 'Found before midnight', near: 'Found on the last pass', lost: 'Nothing where you sent them' },
  },

  // ----------------------------------------------------------------- The Coral Star: Latha
  'marguerite:1': {
    stake: 'Battery',
    onTheLine: {
      plotted: ['I am doing the same sums here, with a pencil. We shall compare.', 'Take your time. Not too much of it. The battery is not what it was.'],
      idle: 'Night shift? If you have fallen asleep, I shall be very disappointed.',
      land: 'If we were on land, I would have noticed. I would be having breakfast.',
      hurry: 'The battery light is blinking at me. I find it rude.',
    },
    heard: { fix: 'Yes. Yes, that is what I have. Well done.', near: 'Hm. Not what I have. Somewhere between us, then.', lost: 'No. I am looking at the sea. You are looking at something else.' },
    headline: { fix: 'Latha agrees, to a pencil width', near: 'Half a day apart', lost: 'Latha is unconvinced' },
  },
  'marguerite:2': {
    stake: 'Battery',
    onTheLine: {
      plotted: ['We are still drifting. The sea does not care about your pencil.', 'Anjali, if you can hear me, thank you. Night shift, keep going.'],
      idle: 'Night shift? A cork is a very patient thing. I am less patient.',
      land: 'There is no land. There is only a great deal of water, all of it moving.',
      hurry: 'The battery is going. I would like an answer before it does.',
    },
    heard: { fix: 'A freighter? Then I shall put the kettle on.', near: 'They are coming? Good. We will light everything we have.', lost: 'Very well. We shall wait. We are good at waiting.' },
    headline: { fix: 'A freighter turns for them', near: 'Found on the second pass', lost: 'Still drifting' },
  },
  // Her battery dies at the end of the call: silence after that is the point.
  'marguerite:3': {
    stake: 'Before morning',
    headline: { fix: 'Under tow by morning', near: 'Found by a hand flare', lost: 'Found by accident' },
  },

  // ----------------------------------------------------------------- Himadri Drift: Anand
  'vega:1': {
    stake: 'Battery',
    onTheLine: {
      plotted: ['Tsering asks if you are nearly done. She is cold. I am also cold, but I am being brave about it.', 'Tsering says you draw a very straight line. From her, that is a compliment.'],
      idle: 'Hello? Night shift? The ice is very quiet. I would prefer it if you were not.',
      land: 'Land? I wish. This is ice, on top of a great deal of sea.',
      hurry: 'The battery does not like the cold. Neither do I. Quickly, please.',
    },
    heard: { fix: 'Ha! Tsering, did you hear that? I told you!', near: 'Hm. Not quite what I made it. We shall see tomorrow.', lost: 'Are you sure? I am looking at a great deal of ice.' },
    headline: { fix: 'Tsering owes a jar of pickle', near: 'Nobody wins the pickle', lost: 'Open water, apparently' },
  },
  'vega:2': {
    stake: 'Battery',
    onTheLine: {
      plotted: ['Did she say the time? She said the time. You remember it?', 'Tsering is boiling snow for tea. Take as long as the tea takes.'],
      idle: 'Night shift? You have gone very quiet. Is it the frozen watch?',
      land: 'Land would be nice. We have ice. It is moving.',
      hurry: 'My radio is getting sleepy in the cold. Hurry, please.',
    },
    heard: { fix: 'South and east? Towards the water? Ah.', near: 'Close enough to worry about. Thank you.', lost: 'Backwards against the wind? That does not sound like ice.' },
    headline: { fix: 'The floe is moving south', near: 'The drift is right', lost: 'The ice went backwards' },
  },
  'vega:3': {
    stake: 'Before the fog',
    onTheLine: {
      plotted: ['Tsering is watching the crack. It is wider than it was.', 'Whatever you have, the helicopter only gets one try!'],
      idle: 'Night shift? We are on the small half. Please do not forget us.',
      land: 'Land? No. A small piece of ice, getting smaller.',
      hurry: 'There is fog coming in over the ice. If it reaches us, the helicopter cannot fly!',
    },
    heard: { fix: 'I can hear it! I can hear the helicopter!', near: 'Nothing yet. Tsering, the flare! Light the flare!', lost: 'Nothing. We will wait. We are very good at waiting now.' },
    headline: { fix: 'Straight to them', near: 'Saved by a smoke flare', lost: 'Two more days on the ice' },
  },

  // ----------------------------------------------------------------- Marigold: Kabir
  'halcyon:1': {
    stake: 'Signal',
    onTheLine: {
      plotted: ['Take your time. I am not going anywhere quickly. Or rather, I am, but not on purpose.', 'I can see the stars very clearly from up here. I find them a comfort. Do carry on.'],
      idle: 'Hello? I am still here. It is rather lonely at this height.',
      land: 'Land? I do not think so. It is very dark and very wet-looking below me.',
      hurry: 'Shanta says my signal is fading. I should not like to drift out of earshot.',
    },
    heard: { fix: 'Splendid. I shall write that down.', near: 'Thank you. I shall take that, gratefully.', lost: 'Are you sure? I really cannot see any mountains.' },
    headline: { fix: 'South of Madagascar', near: 'Near enough, for a balloon', lost: 'No sign of Kilimanjaro' },
  },
  'halcyon:2': {
    stake: 'Signal',
    onTheLine: {
      plotted: ['One look at the sun. It is all I have. I do hope it is enough.', 'Shanta says you are scribbling. I approve of scribbling.'],
      idle: 'Hello? I have measured the sun, and now I am measuring the silence.',
      land: 'I am over water, I promise you. It is the same colour in every direction.',
      hurry: 'Shanta is losing me. If you have an answer, now would be lovely.',
    },
    heard: { fix: 'From a single look at the sun. How very old-fashioned of you!', near: 'Thank you. I shall split the difference with a guess of my own.', lost: 'Hm. I do not think the sun agrees with you.' },
    headline: { fix: 'Found by the noon sun', near: 'Half of a good fix', lost: 'The sun disagrees' },
  },
  'halcyon:3': {
    stake: 'Altitude',
    onTheLine: {
      plotted: ['Still sinking, gently. Do not let me rush you. Actually, do.', 'I can hear the sea now. It sounds larger than I expected.'],
      idle: 'Hello? I am still here, for now. A little lower than before.',
      land: 'Land? I would love some. There is only water coming up to meet me.',
      hurry: 'I can see the waves quite clearly now. Any moment.',
    },
    heard: { fix: 'A boat! I can see its lights! How very kind of everyone.', near: 'By morning? Then I have time for a chapter or two.', lost: 'Ah well. I have a book and a biscuit. I shall wait.' },
    headline: { fix: 'Out of the sea before it sinks', near: 'Found at first light', lost: 'Found the next afternoon' },
  },

  // ----------------------------------------------------------------- The Magpie: she is the one you are after
  'lamp:1': {
    stake: 'Before she is out of range',
    onTheLine: {
      plotted: ['Are you drawing lines, coast guard? How sweet.', 'Lines and stars? You will never manage it. Will you?'],
      idle: 'Coast guard? Have you given up already? I am so disappointed.',
      land: 'Land? Oh, you are cold. You are very cold.',
      hurry: 'I am nearly out of your range, coast guard. Toodle-oo!',
    },
    heard: { fix: 'Who told you that? Oh, I do not like this at all.', near: 'Close! But not close enough. Do try again.', lost: 'Wrong sea, coast guard. Wrong sea entirely!' },
    headline: { fix: 'Rohan is on her trail', near: 'The right sea, at least', lost: 'A boat full of dried fish' },
  },
  'lamp:2': {
    stake: 'Before she takes off',
    onTheLine: {
      plotted: ['Which of my three things was the fib? I shall never tell.', 'Thinking very hard, coast guard? I can hear it from here.'],
      idle: 'Coast guard? It is very dull being chased if nobody chases you.',
      land: 'Inland? In a seaplane? Really, coast guard.',
      hurry: 'My tanks are nearly full. Last chance, coast guard!',
    },
    heard: { fix: 'Who told you? Was it the fisherman? It was the fisherman.', near: 'Wrong beach! But I really ought to be going.', lost: 'You believed me? How lovely. Nobody ever believes me.' },
    headline: { fix: 'The lagoon, found', near: 'The right coast, the wrong beach', lost: 'You believed the lie' },
  },
  'lamp:3': {
    stake: 'Before the ship is in place',
    onTheLine: {
      plotted: ['Doing sums, coast guard? I can almost hear the pencil.', 'Two hundred and fifty an hour, and not one more. It is a very honest plane.'],
      idle: 'So quiet. I do hope you have not fallen asleep.',
      land: 'Land? I land on water, coast guard. It is in the name.',
      hurry: 'The atoll should be over the horizon soon. Lovely evening for it.',
    },
    heard: { fix: 'Is that a ship? With every light on? You clever thing.', near: 'I can see your ship, coast guard. You are a little off.', lost: 'Nothing ahead but sea and stars. Goodbye, coast guard!' },
    headline: { fix: 'Headed off', near: 'She lands beside the ship anyway', lost: 'She reaches the atoll alone' },
  },

  // ----------------------------------------------------------------- Three Lights: one night, four calls
  'meet:1': {
    stake: 'Diya’s fever',
    onTheLine: {
      plotted: ['Please hurry. She keeps asking how long.', 'Is it working? Can you see where we are?'],
      idle: 'Hello? Hello? Are you still there? Please do not go!',
      land: 'There is no land anywhere. Only sea, all the way round!',
      hurry: 'Her fever is going up. I can feel it from here. Please!',
    },
    heard: { fix: 'You found us? You really found us? Diya, they found us!', near: 'Roughly? All right. Roughly is better than nothing!', lost: 'That does not sound right. But please, send someone anyway!' },
    headline: { fix: 'The Tern, to a pencil point', near: 'The Tern, roughly', lost: 'The Tern, found by an airliner' },
  },
  'meet:2': {
    stake: 'Seaplane fuel',
    onTheLine: {
      plotted: ['The pilot is tapping the fuel gauge. I am pretending not to notice.', 'I have a patient waiting. Please be quick, and please be right.'],
      idle: 'Hello? Are you there? The pilot is starting to look at me.',
      land: 'Land? All I can see is cloud, and the pilot swears it is sea underneath.',
      hurry: 'The pilot says we cannot circle much longer. Decide for us.',
    },
    heard: { fix: 'He is turning already. Good. I hate circling.', near: 'He grumbled, but he is turning. Close enough.', lost: 'He is shaking his head. I will try to persuade him.' },
    headline: { fix: 'The seaplane is on course', near: 'Near enough to turn', lost: 'The pilot says no' },
  },
  'meet:3': {
    stake: 'Diya’s time',
    onTheLine: {
      plotted: ['Take your time. Not much of it, but take it.', 'The second mate is shooting the star again, just to be sure.'],
      idle: 'Night shift? We are holding our course and holding our breath.',
      land: 'Land? We would have heard it on the hull by now.',
      hurry: 'The yacht cannot wait much longer. Neither can we.',
    },
    heard: { fix: 'Good. Then I know where we are, and so does everyone else.', near: 'Close enough for a ship this size. Thank you.', lost: 'I will write it down. I am not sure I will use it.' },
    headline: { fix: 'The Banyan, found', near: 'The Banyan, nearly', lost: 'Arun trusts his own chart' },
  },
  'meet:4': {
    stake: 'Diesel',
    onTheLine: {
      plotted: ['Is there a place? Is there really a place we can all reach?', 'The doctor says hold on. I am holding on.'],
      idle: 'Hello? Please, everyone is waiting for you!',
      land: 'Land? No, no, we need to meet at sea!',
      hurry: 'The diesel is going. Please choose a place!',
    },
    heard: { fix: 'I can see lights! The seaplane! Diya, it is the doctor!', near: 'We are going. I hope they are there. Please be there!', lost: 'We cannot reach it! Somebody, please, come and get us!' },
    headline: { fix: 'Three craft, one patch of sea', near: 'Everyone made it, late', lost: 'Out of reach' },
  },

  // ----------------------------------------------------------------- Nobody in danger on the line: headlines only
  'numbers:1': { headline: { fix: 'The numbers stop', near: 'The numbers stop mid-count', lost: 'A correction' } },
  'numbers:2': { headline: { fix: 'There you are', near: 'Nearly home', lost: 'Look out of the window' } },
  'bottle:1': { headline: { fix: 'The right water', near: 'Near enough to know which reefs', lost: 'Backwards means backwards' } },
  'bottle:2': { headline: { fix: 'Thirty-nine years late', near: 'The course she was on', lost: 'A careful man, made careless' } },
  'bottle:3': { headline: { fix: 'The bell comes up', near: 'Found after a week', lost: 'Latha finds her without you' } },
};
