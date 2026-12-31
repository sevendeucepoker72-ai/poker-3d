// Online League Rules - the text players read on americanpubpoker.online
// (owner decisions 2026-11-21: a free No-Limit Hold'em tournament Monday to
// Saturday at 6:00 PM MT, one re-entry, points like a live venue league, the
// top 5 each night earn a weekly qualifier credit, the nightly winner a
// 1-month seat subscription to a live game).
//
// OWNER-APPROVED 2026-11-21 ("Use your picks"): change it only with the
// owner, then bump ONLINE_LEAGUE_RULES_UPDATED.
// Owner change 2026-11-25 ("signup should be 3 hours before"): sign-up opens
// at 3:00 PM MT (was 4:00 PM), matching poker-server 32533fe
// ONLINE_LEAGUE_SIGNUP_OPENS_BEFORE_MS = 3 h. Nothing else in the text changed.
// Owner change 2026-11-25 ("It should be more clear its a 1month seat
// subscription to a live game"): the prize lines name the prize a "1-month
// seat subscription" (one month of the player app's paid seat subscription),
// never "a free month in a chair". Only the prize description changed.
// Owner change 2026-11-25 ("It currently says if your not online at start you
// are removed. It should seat you and blind you out", Online League only): a
// registrant not online at the start is seated and blinded out, never
// released (poker-server qualifierNoShow.noShowsSeatedAbsent). Two Schedule
// lines added.
// Owner 2026-12-31 (answer to "Fix the 7:00 PM rule?"): "1 fix it, they have to
// be gone from start time all the way to 1 hour past start - never playing 1
// hand or they have to be gone for 20 straight hands". On a league night a
// player is removed for being away in those two cases only; either way he
// finishes in the next place, like a bust. Three Schedule lines after the two
// no-show lines, each one standing on its own, shown only while the league item
// carries the server's sitOutLimitHands:
//   1. "away from the start until 7:00 PM MT and never play a hand": this order.
//      It replaces the 7:00 PM rule of 2026-11-25, which also removed somebody
//      who had been there (signed up at 6:59, or back with I'm back).
//   2. "away or sitting out for {sitOutLimitHands} hands in a row": this order
//      too ("sitting out": he may be at the table with Sit Out on), over the
//      older one of 2026-11-25 (FIX 2: 30 hands in a row, every tournament).
//      The number is 20 here because the SERVER says 20 for a league night (30
//      for every other tournament); never write a number in this line.
//   3. "not played a hand yet ... never removed for being away before 7:00 PM
//      MT": the older order of 2026-11-25 ~11:15 PM MT, which stays ("A player
//      who is seated before 6 and then leaves before never played a hand so
//      they should get the 1st hour to play a hand"): before 7:00 PM he is not
//      removed at 20 hands either. "For being away": his blinds can still bust
//      him before it.
// They replaced the two lines "If you have not played a hand yet, you have
// until late entry closes ..." and "Once you have played a hand, you can't sit
// out more than ...". A no-show is still never "released". The two no-show
// lines above them are locked word for word.
//
// Same shape as content/qualifierRules.js QUALIFIER_RULES, so the same rules
// window (components/ui/QualifierRules.jsx) renders it: [{ heading, rules }],
// a rule is a plain string or { needs, text, otherwise }. The keys this page
// uses (content/qualifierRules.js qualifierRulesContext, from the league item
// the player opened the rules from):
//   leaguePoints    the server says the night's points are on
//   leaguePrize     the server says the winner's chair prize is on
//   leagueMinField  the server set a minimum number of finishers for the
//                   night's weekly credits + prize ({leagueMinField}); absent
//                   = no minimum
//   sitOutLimitHands the server removes a player who is away for this many
//                   hands in a row (20 on a league night), and one who was
//                   away from the start until late entry closes and never
//                   played a hand ({sitOutLimitHands});
//                   absent = no such line
// So a line about points, credits or the prize shows only while the server
// gives them. Never write a rule here that the code does not do.
// Plain ASCII, short sentences, no dashes as asides (AGENT.md rule 20).
//
// Pure data, no imports: content/qualifierRules.js imports this module.

export const ONLINE_LEAGUE_RULES_TITLE = 'Online League Rules';

/** The line under the title of the rules window. */
export const ONLINE_LEAGUE_RULES_SUBTITLE = 'Monday to Saturday at 6:00 PM MT on americanpubpoker.online';

/** The day these rules were last changed (YYYY-MM-DD). */
export const ONLINE_LEAGUE_RULES_UPDATED = '2026-12-31';

export const ONLINE_LEAGUE_RULES = [
  {
    heading: 'Free to enter',
    rules: [
      'The Online League is free. No purchase or payment of any kind is needed to enter, play or win.',
      'Buying chips, VIP or anything else gives no advantage.',
      'Chips are play money with no cash value.',
    ],
  },
  {
    heading: 'Who can play',
    rules: [
      'Open to anyone signed in on americanpubpoker.online with an American Pub Poker account.',
      'One account per person.',
    ],
  },
  {
    heading: 'Schedule',
    rules: [
      'The Online League plays Monday to Saturday at 6:00 PM MT.',
      'Sign-up opens at 3:00 PM MT. Tap Register on the Online League card.',
      'Late entry and one re-entry are open until 7:00 PM MT.',
      'If you registered but are not online when it starts, you are still seated and blinded out.',
      'You are dealt in and your blinds are posted until you sign in on americanpubpoker.online and take your seat.',
      // Owner 2026-12-31: removed for being away in two cases only (lines 1 and
      // 2); line 3 is his older order of 2026-11-25, which stays (the header).
      {
        needs: ['sitOutLimitHands'],
        text: 'If you are away from the start until 7:00 PM MT and never play a hand, you are removed then and finish in the next place.',
      },
      {
        needs: ['sitOutLimitHands'],
        text: 'If you are away or sitting out for {sitOutLimitHands} hands in a row, you are removed and finish in the next place.',
      },
      {
        needs: ['sitOutLimitHands'],
        text: 'If you have not played a hand yet, you are never removed for being away before 7:00 PM MT.',
      },
      'Levels are 10 minutes long, with a 5-minute break after every 5 levels.',
      'All times are Mountain Time (MT).',
    ],
  },
  {
    heading: 'Points and weekly credits',
    rules: [
      {
        needs: ['leaguePoints'],
        text: 'Points use the same points table as the live American Pub Poker leagues. Your points post to the Online League standings.',
      },
      {
        needs: ['leaguePoints'],
        text: 'The top 5 each night earn a weekly qualifier credit for the Sunday Weekly Qualifier.',
      },
      {
        needs: ['leaguePoints', 'leagueMinField'],
        text: 'On a night with fewer than {leagueMinField} finishers, points still count, but no weekly qualifier credits or prizes are given.',
      },
    ],
  },
  {
    heading: "Nightly winner's prize",
    rules: [
      {
        needs: ['leaguePrize'],
        text: 'The winner each night gets a 1-month seat subscription (4 weekly games) to a live American Pub Poker game the winner chooses.',
      },
      {
        needs: ['leaguePrize'],
        text: 'No purchase, VIP or card is needed to claim it. The 1-month seat subscription is never charged.',
      },
      {
        needs: ['leaguePrize'],
        text: "The prize depends on seat availability and the venue's own house rules, including age limits.",
      },
      {
        needs: ['leaguePrize'],
        text: 'It has no cash value and cannot be transferred. Claim it in the American Pub Poker app within 90 days.',
      },
    ],
  },
  {
    heading: 'Fair play',
    rules: [
      'American Pub Poker may void points, credits or prizes for multiple accounts, collusion or cheating.',
    ],
  },
];
