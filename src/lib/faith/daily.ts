import type { Passage } from "./bible";
import { MORE_WORDS } from "./daily-more";

/**
 * The Daily Word: one passage a day, rotated by day of year, each paired with
 * a question to sit with and one concrete thing to do. Only references live
 * here — the words themselves come from the bundled translation, so they are
 * always exact.
 *
 * Themes cycle so no week is all comfort or all challenge: identity, trust,
 * discipline, stewardship, love, courage, rest, purpose, holiness, hope.
 */

export interface DailyWord {
  ref: Passage;
  theme: string;
  /** A question to journal on. */
  reflect: string;
  /** One small act of obedience for today. */
  act: string;
}

const w = (book: string, chapter: number, verse: number, to: number | undefined, theme: string, reflect: string, act: string): DailyWord =>
  ({ ref: { book, chapter, verse, to }, theme, reflect, act });

const CORE_WORDS: DailyWord[] = [
  w("pro", 3, 5, 6, "Trust", "Where am I leaning on my own understanding instead of asking God first?", "Before your next big decision today, stop and pray about it in one honest sentence."),
  w("jos", 1, 9, undefined, "Courage", "What have I been avoiding because I am afraid?", "Do the thing you have been putting off — or take the first ten-minute step of it."),
  w("phi", 4, 6, 7, "Peace", "What is the anxiety underneath my busyness right now?", "Write down three worries and pray over each one by name, with thanksgiving."),
  w("mat", 6, 33, undefined, "Priorities", "If someone audited my calendar and my wallet, what would they say I seek first?", "Give the first hour of work, or the first cedi of income today, to God on purpose."),
  w("rom", 12, 2, undefined, "Renewal", "Which pattern of this world have I quietly copied?", "Replace one hour of scrolling with Scripture, a book, or a walk in prayer."),
  w("isa", 40, 31, undefined, "Strength", "Where am I running on my own fuel?", "Take a deliberate pause today: ten minutes of silence before God, phone in another room."),
  w("jer", 29, 11, undefined, "Hope", "What future am I afraid of, and what does God say about it?", "Write one sentence of hope about the season you are in."),
  w("luk", 16, 10, undefined, "Faithfulness", "What 'small thing' have I treated carelessly?", "Finish one small task excellently today, as if Christ were the client."),
  w("pro", 21, 5, undefined, "Diligence", "Where am I hasty with money or plans?", "Write a plan for one goal this week before you spend a cedi on it."),
  w("gal", 6, 9, undefined, "Perseverance", "Where am I tempted to quit just before the harvest?", "Show up to the hard thing once more today, without complaining."),
  w("psa", 23, 1, 3, "Rest", "What would it look like to let the Shepherd lead today?", "Sleep on time tonight. Rest is an act of trust."),
  w("2ti", 1, 7, undefined, "Courage", "Which of the three — power, love, a sound mind — do I most need today?", "Speak up for something right, kindly and clearly."),
  w("jam", 1, 5, undefined, "Wisdom", "What do I need wisdom for this week?", "Ask God for wisdom on one specific problem, then ask one wise person too."),
  w("mic", 6, 8, undefined, "Justice", "Who around me needs justice, mercy or humility from me?", "Do one act of mercy for someone who cannot repay you."),
  w("joh", 15, 5, undefined, "Abiding", "What am I trying to produce without staying connected to the Vine?", "Pray before you open your laptop or your books today."),
  w("pro", 22, 7, undefined, "Stewardship", "Is any debt quietly mastering me?", "List every debt you owe today, with amounts. Light breaks bondage."),
  w("mal", 3, 10, undefined, "Generosity", "Do I give first, or from whatever is left?", "Set your tithe aside first from the next money that comes in."),
  w("2co", 9, 7, undefined, "Generosity", "Do I give gladly, or out of pressure?", "Give something today — money, time or a meal — cheerfully and in secret."),
  w("ecc", 4, 9, 10, "Community", "Who lifts me up when I fall, and whom do I lift?", "Call or text a brother who is struggling. Don't wait to be asked."),
  w("pro", 27, 17, undefined, "Accountability", "Who is allowed to sharpen me?", "Share one real struggle with a trusted believer this week."),
  w("1co", 10, 13, undefined, "Holiness", "What is the 'way of escape' for my most common temptation?", "Remove one trigger from your phone or your room today."),
  w("psa", 119, 9, 11, "Purity", "What am I hiding in my heart — the Word, or something else?", "Memorise this passage before the day ends."),
  w("mat", 5, 16, undefined, "Witness", "Would anyone at school or work know I follow Jesus from how I work?", "Do your work today so well that it honours God, without telling anyone."),
  w("col", 3, 23, 24, "Work", "Who am I really working for?", "Pick your least-loved task and do it first, heartily, as unto the Lord."),
  w("pro", 4, 23, undefined, "The heart", "What is flowing out of my heart lately — in words, in screens, in spending?", "Guard your inputs today: no content you would be ashamed to watch with Jesus."),
  w("heb", 12, 1, 2, "Endurance", "What weight do I need to lay aside — not sin, just weight?", "Cut one distraction from this week's schedule."),
  w("rom", 8, 28, undefined, "Providence", "What disappointment might God be weaving into good?", "Thank God specifically for something that went wrong recently."),
  w("rom", 8, 38, 39, "Identity", "Do I live like someone who cannot be separated from God's love?", "Say out loud: 'Nothing can separate me from the love of God in Christ.'"),
  w("2co", 5, 17, undefined, "Identity", "Which 'old thing' do I keep dragging into the new creation?", "Forgive yourself for one past failure that God has already forgiven."),
  w("eph", 2, 10, undefined, "Purpose", "What good work has God prepared that I keep postponing?", "Write down one way your skills could serve someone this month."),
  w("1pe", 5, 6, 7, "Humility", "What care am I still carrying instead of casting?", "Name the care, pray over it, and leave it. Then act on what is yours to do."),
  w("psa", 46, 10, undefined, "Stillness", "When did I last stop long enough to know He is God?", "Five minutes of silence, no phone, no music. Just be still."),
  w("lam", 3, 22, 23, "Mercy", "What mercy did I receive this morning that I have not noticed?", "Write three new mercies from the last 24 hours."),
  w("deu", 8, 18, undefined, "Provision", "Do I credit God or myself for my income?", "Thank God for one source of income by name, and steward it well today."),
  w("pro", 13, 11, undefined, "Saving", "Is my money growing 'little by little', or not at all?", "Move even a small amount into savings today."),
  w("luk", 14, 28, undefined, "Planning", "What am I building without counting the cost?", "Write a simple budget for your next big purchase or goal."),
  w("pro", 6, 6, 8, "Diligence", "Where am I waiting for a supervisor before doing what is right?", "Do one thing today that no one will ask you to do."),
  w("1ti", 6, 6, 8, "Contentment", "What 'one more thing' am I sure would finally satisfy me?", "Go a full day without buying anything you don't need."),
  w("heb", 13, 5, undefined, "Contentment", "Where does the love of money show up in my thoughts?", "Unsubscribe from one thing that makes you want what you don't need."),
  w("mat", 6, 19, 21, "Treasure", "Where is my treasure — and therefore where is my heart?", "Give towards something eternal this week: a person, a church, a mission."),
  w("joh", 13, 34, 35, "Love", "Who is hardest for me to love right now?", "Do one specific kind thing for that person today."),
  w("1co", 13, 4, 7, "Love", "Which line of this passage do I fail most often?", "Practise that one line deliberately all day."),
  w("eph", 4, 32, undefined, "Forgiveness", "Who am I still holding a debt against?", "Pray a blessing over the person who hurt you, by name."),
  w("col", 3, 13, undefined, "Forgiveness", "Have I forgiven the way I have been forgiven?", "Release one grudge in writing, then tear the paper up."),
  w("jam", 1, 19, 20, "Self-control", "When did my anger last speak before my ears listened?", "In every conversation today, listen fully before you reply."),
  w("pro", 16, 3, undefined, "Plans", "Have I committed this week's plans to the Lord, or only to my calendar?", "Pray through tomorrow's planner tonight, item by item."),
  w("pro", 16, 9, undefined, "Surrender", "Can I hold my plans with an open hand?", "When something interrupts your plan today, respond with grace, not frustration."),
  w("isa", 41, 10, undefined, "Fear", "What am I afraid of losing?", "Tell God plainly what you fear, then read this verse out loud three times."),
  w("psa", 37, 4, 5, "Desire", "Am I delighting in God, or only in what He gives?", "Spend ten minutes worshipping without asking for anything."),
  w("mat", 11, 28, 30, "Rest", "What am I carrying that Jesus never asked me to carry?", "Take a true Sabbath block this week: no work, no guilt."),
  w("gal", 5, 22, 23, "Character", "Which fruit is most missing in my life this season?", "Pick one fruit and ask a friend how you are doing at it."),
  w("phi", 4, 8, undefined, "Thought life", "What did I spend most of my thinking on yesterday?", "Each time a toxic thought comes today, replace it with one thing on this list."),
  w("phi", 4, 11, 13, "Contentment", "Have I learned to be content in this season, or only in the next one?", "Thank God for three things about where you are right now."),
  w("phi", 4, 19, undefined, "Provision", "Which need am I trying to supply by anxiety instead of prayer?", "Pray over your budget, line by line."),
  w("joh", 14, 27, undefined, "Peace", "What is stealing my peace today?", "Turn off notifications for an hour and sit with Jesus' words."),
  w("1jo", 1, 9, undefined, "Confession", "What have I not yet brought into the light?", "Confess it to God today, and if it involves someone, make it right."),
  w("psa", 51, 10, 12, "Repentance", "Is my heart clean, or just busy?", "Pray Psalm 51:10 slowly, three times, and mean it."),
  w("mat", 7, 7, 8, "Prayer", "What have I stopped asking for?", "Add one bold request to your prayer list today."),
  w("1th", 5, 16, 18, "Gratitude", "What would change if I gave thanks in everything today?", "Write five things you are thankful for before bed."),
  w("psa", 90, 12, undefined, "Time", "If I numbered my days, what would I stop doing?", "Audit yesterday: which hour did you waste? Redeem that hour today."),
  w("eph", 5, 15, 16, "Time", "Am I walking wisely, or just walking?", "Plan tomorrow tonight. Give every hour a purpose."),
  w("ecc", 3, 1, undefined, "Seasons", "What season am I in, and am I fighting it?", "Name your season in one word and ask God what it is for."),
  w("rom", 5, 3, 5, "Suffering", "What is my current trial producing in me?", "Thank God for one thing hardship has taught you."),
  w("2co", 12, 9, 10, "Weakness", "Which weakness am I hiding instead of offering to God?", "Admit one weakness honestly to God and to one person."),
  w("1co", 6, 19, 20, "Body", "Am I honouring God with my body — food, sleep, movement, purity?", "Move your body for 30 minutes today as an act of worship."),
  w("3jo", 1, 2, undefined, "Wholeness", "Is my soul prospering as much as I want my finances to?", "Give as much attention to your soul today as you give to your money."),
  w("pro", 10, 4, undefined, "Diligence", "Where is my hand slack?", "Do one focused 45-minute deep-work session with no phone."),
  w("pro", 11, 24, 25, "Generosity", "Do I believe generosity leads to life, or to loss?", "Water someone else today — encourage, give, or help."),
  w("act", 20, 35, undefined, "Giving", "When did I last feel the blessedness of giving?", "Bless someone this week without telling anyone."),
  w("rom", 13, 8, undefined, "Debt", "Which debt can I attack this month?", "Make an extra payment, however small, on one debt."),
  w("neh", 8, 10, undefined, "Joy", "Is my strength coming from circumstances or from the joy of the Lord?", "Sing one worship song out loud today."),
  w("isa", 26, 3, undefined, "Focus", "Where is my mind 'stayed' most of the day?", "Set three reminders today simply to turn your thoughts to God."),
  w("psa", 139, 23, 24, "Searching", "What would God find if I let Him search my heart today?", "Pray these two verses honestly and write what comes to mind."),
  w("mat", 25, 21, undefined, "Reward", "Will I hear 'well done' for how I am handling what I have?", "Review your week: what did you steward well, and what poorly?"),
  w("joh", 10, 10, undefined, "Abundant life", "What is the thief stealing in my life right now?", "Take back one thing the enemy has been stealing — your sleep, your focus, your joy."),
  w("hab", 3, 17, 18, "Joy anyway", "Can I rejoice even if the numbers don't move this month?", "Praise God for who He is, not for what He has given."),
];

/** 535 passages in all — more than a year, so no verse repeats within twelve months. */
export const DAILY_WORDS: DailyWord[] = [...CORE_WORDS, ...MORE_WORDS];

/** Days since 1 Jan of the date's year, 0-based. */
function dayOfYear(d: Date): number {
  const start = new Date(d.getFullYear(), 0, 1);
  return Math.floor((d.getTime() - start.getTime()) / 86_400_000);
}

export function wordFor(date: Date): DailyWord {
  // Consecutive days take consecutive passages, and the list is longer than a
  // year, so nothing repeats within twelve months. The year offset moves each
  // date to a different passage next year.
  const i = (dayOfYear(date) + date.getFullYear() * 7) % DAILY_WORDS.length;
  return DAILY_WORDS[i];
}
