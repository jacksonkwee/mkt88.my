export type GuideSection = {
  heading: string;
  paragraphs: string[];
  bullets?: string[];
};

export type Guide = {
  slug: string;
  title: string;
  description: string;
  updated: string;
  readingMinutes: number;
  dek: string;
  sections: GuideSection[];
};

/**
 * Original help articles for people using the results, history and alert tools.
 * They explain how to read the data and how MKT88 handles it; they do not
 * predict draws or recommend betting.
 */
export const GUIDES: Guide[] = [
  {
    slug: "how-to-read-4d-results",
    title: "How to Read 4D Results: Prize Tiers, Jackpots and Draw Dates",
    description: "A clear guide to reading a 4D result card, including draw date, draw number, first, second and third prizes, Special, Consolation and jackpot rows.",
    updated: "2026-12-17",
    readingMinutes: 6,
    dek: "A result card contains more than one number. This guide explains each row and the details worth checking before you read a result as final.",
    sections: [
      {
        heading: "Start with the date and draw number",
        paragraphs: [
          "Every result on MKT88 is tied to a game, a draw date and, where the operator publishes one, a draw number. Read those three details first. A number that looks familiar can belong to a previous draw, while a draw number helps distinguish two publications made on the same day.",
          "The date line can also contain a short weekday label. Treat the date and draw number as identifiers, not decoration. If you compare MKT88 with an operator notice or a ticket, they should match before the prize numbers are compared.",
        ],
      },
      {
        heading: "The first, second and third prizes are distinct rows",
        paragraphs: [
          "The top of a 4D card normally lists the 1st, 2nd and 3rd prizes separately. Each prize has its own four-digit number. They are not three parts of one number, and a Special or Consolation number should not be moved into a top-prize row.",
          "Some games use letters or zodiac labels beside a prize. For example, a card may pair a winning number with a zodiac symbol, or identify a prize booth with a letter. Where an operator publishes those labels, MKT88 keeps them with the number because the label is part of the published result.",
        ],
      },
      {
        heading: "Special and Consolation prizes use their own tables",
        paragraphs: [
          "Below the main prizes, most cards show separate Special 特别奖 and Consolation 安慰奖 tables. These rows contain additional winning numbers and should be read left to right within each table.",
          "Some operators publish fewer than the maximum number of entries for a draw. When a source supplies an empty or unavailable box, MKT88 may show dashes or a blank pending cell instead of inventing a number. Wait for a confirmed value before treating a blank as a published result.",
          "A number can appear in more than one place on a card, but each appearance has the rank and table shown beside it. Do not merge Special and Consolation into one undifferentiated list.",
        ],
      },
      {
        heading: "Jackpot rows are not ordinary 4D prize rows",
        paragraphs: [
          "Magnum 4D Jackpot, Magnum Jackpot Gold, Da Ma Cai jackpots and Sports Toto jackpot games have extra rows for combinations, prize pools, prize amounts, winning units or status words. These describe a separate jackpot game; they are not extra 1st, 2nd or 3rd prizes for the basic 4D draw.",
          "A jackpot amount may change while the operator processes a draw. MKT88 therefore avoids presenting an old pool figure as a current one. During an update the cell can briefly be blank or show dashes. The live sync fills it after a current value is available.",
        ],
      },
      {
        heading: "One operator can publish several different formats",
        paragraphs: [
          "Magnum publishes Magnum 4D, Magnum Life and Magnum Jackpot Gold. Da Ma Cai publishes 1+3D and 3+3D. Sports Toto covers 4D, 5D, 6D, Star Toto, Power Toto and Supreme Toto. Each format has its own rules and layout.",
          "The 5D and 6D rows in a Sports Toto card are not four-digit results, and a 3+3D result is not the same thing as a standard four-digit prize. Read the heading above a table before copying a value from it.",
          "In East Malaysia, Sabah 88 4D, Sandakan 4D and Special Cash Sweep 4D each follow their own draw schedule. A game that did not draw today is still showing its most recent published result, so its date is the quickest way to confirm which draw you are looking at.",
        ],
      },
      {
        heading: "Check the status, then verify important details",
        paragraphs: [
          "MKT88 can show a waiting status before numbers appear, a live state while a draw is being published, and a synced label once the page has received its data. The exact wording can change, but the principle is simple: a card is most trustworthy after the draw is complete and the date, draw number and prize rows are filled.",
          "MKT88 is an independent information service, not a lottery operator. For anything important, compare the final result with the official operator. The card reading skill is the same: match the game, date, draw number and prize row before using a result.",
        ],
      },
    ],
  },
  {
    slug: "how-mkt88-checks-results",
    title: "How MKT88 4D Checks and Updates Draw Results",
    description: "How MKT88 4D collects published results, cross-checks sources, guards against stale draws and handles delays or correction reports.",
    updated: "2026-12-17",
    readingMinutes: 7,
    dek: "Live results are a data problem before they are a design problem. Here is the process MKT88 uses to decide what should appear on the board.",
    sections: [
      {
        heading: "Why two result pages can disagree",
        paragraphs: [
          "Operators can publish a draw in stages: first one format or page, then another, followed by amendments or later jackpot figures. Mirrors and feeds cache those pages for different lengths of time. As a result, two sites can show different values for several minutes without either site deliberately inventing a number.",
          "A feed can also be late. A page from yesterday can remain available while today's draw is being processed. If another source copies that page without checking its date, yesterday's numbers can be presented as if they were new. That is a stale result rather than a fresh one.",
        ],
      },
      {
        heading: "MKT88 reads published information from more than one place",
        paragraphs: [
          "Results are collected from lottery operators' published pages and feeds and from public result sources used for comparison. The goal is not to choose whichever feed responds first. It is to decide whether a value matches a published result for the same game, date and draw.",
          "Coverage differs by game. Singapore 4D can be checked against Singapore Pools material; Perdana and Lucky HariHari use their operator feeds; Nine Lotto is collected from its published source. For Malaysian games, operator pages and independent feeds are compared where they are available.",
          "No automated system is perfect. An operator can correct a page, a network request can time out, or an upstream layout can change. MKT88 treats verification as an ongoing process rather than a one-time guarantee.",
        ],
      },
      {
        heading: "Date and draw-number checks stop old data replacing new data",
        paragraphs: [
          "A four-digit number by itself does not prove that a result is current. The software therefore checks the draw date before accepting an update. If an incoming snapshot is dated earlier than the draw already on a card, the older snapshot is refused.",
          "The page also remembers the newest draw it has shown during that visit. That prevents flicker: without the guard, an old source that arrives a second later could temporarily replace a newer result with yesterday's board.",
          "For Grand Dragon and other games whose formats change during a live draw, an emptied box can itself be meaningful data. When a number is promoted to a main prize and the operator blanks its old row, MKT88 carries the blank rather than leaving the previous value behind.",
        ],
      },
      {
        heading: "A delayed update keeps the last good board",
        paragraphs: [
          "When a source is slow or refuses a read, the best available state is usually the last complete result, not a half-empty new one. MKT88 keeps that board and marks update status separately. A card is not cleared just because one request failed.",
          "This is why the word Synced matters. The numbers on the card can be from an earlier draw while MKT88 is still waiting for the next publication. Always look at the date and draw number, and do not assume that every card changes at exactly the same moment.",
          "Once a fresh, complete snapshot arrives, the board corrects itself and the synced state updates. During a live publication, individual cells can fill over several seconds while the operator releases rows in sequence.",
        ],
      },
      {
        heading: "Jackpots and amounts get extra protection",
        paragraphs: [
          "Jackpot figures can move independently of the winning numbers. A pool displayed in a cached page may be out of date even when the prize rows are correct. MKT88 hides a stale jackpot amount until a current snapshot supplies it, rather than leaving an old total on screen.",
          "Where an operator publishes a status such as Partially Won, that status is kept beside the amount. It is not safe to compare two jackpot figures without also comparing their status and the draw date.",
        ],
      },
      {
        heading: "What to do if something looks wrong",
        paragraphs: [
          "Report the game name, draw date, draw number if available, the row you believe is wrong, and a link or screenshot from the official operator. A precise report is much easier to investigate than a screenshot with no date.",
          "MKT88 displays information for reference and is independent of every lottery operator. Even after automated checks, the official operator remains the final authority for prize claims and corrections.",
        ],
      },
    ],
  },
  {
    slug: "number-history-and-permutations-guide",
    title: "How to Use 4D Number History, Permutations and Favourite Numbers",
    description: "Learn how MKT88 4D number history works, when to use exact matches, permutations or reverse patterns, and how to interpret hot-number statistics responsibly.",
    updated: "2026-12-17",
    readingMinutes: 7,
    dek: "History tools answer the question “when did this number appear?” They do not predict the next draw. This guide shows how to ask that question precisely.",
    sections: [
      {
        heading: "What the archive contains",
        paragraphs: [
          "MKT88 Number History 开彩记录 is a searchable archive of published prize entries. The historical collection reaches back to draws from 1985 and grows as new results are added. It is designed for checking appearances, dates, prize rows and related numbers rather than for forecasting.",
          "Coverage is not identical for every operator. Older records and a newer game do not have the same number of past draws. A raw count is therefore more meaningful when you also know the game and the date range being counted.",
        ],
      },
      {
        heading: "Exact number, permutation and reverse are different questions",
        paragraphs: [
          "An exact search asks whether the four digits appeared in one particular order. The number 1234 and the number 4321 are different exact numbers even though they use the same digits.",
          "A permutation or Pau 包 search looks for all arrangements of the same digits. It can be useful when you want to see where a set of digits appeared without fixing their order first. The results are broad, so the same underlying draw may produce several matches.",
          "A reverse or 来回 search pairs a number with its reversed order, such as 1234 and 4321. It is narrower than checking every permutation because digits in the middle are not rearranged.",
        ],
      },
      {
        heading: "Use game, region and prize filters before drawing conclusions",
        paragraphs: [
          "A four-digit combination can appear as a top prize or in a Special or Consolation table. It can also appear in different games on different schedules. Filters let you separate those cases instead of mixing every appearance into one total.",
          "When comparing two numbers, keep the same game set, prize set and date range. If one number has been tracked for longer, or one game draws more often, the larger count may simply reflect more opportunities in the archive.",
          "A result shown more often in the past is a description of that archive. It is not evidence that the number is due, overdue or more likely to appear in the next draw.",
        ],
      },
      {
        heading: "Save numbers you check often",
        paragraphs: [
          "Favourite Numbers 收藏号码 lets you keep a personal list on the device and highlight those numbers when they appear on result pages. You can save direct numbers and use permutation and reverse options so related arrangements stand out too.",
          "Favourites are a convenience for reading results, not a ticket wallet or a betting slip. They do not reserve a number, buy an entry or prove ownership of a prize.",
          "Because the list is stored in the browser or app on that device, clearing site data or using another device can produce a different list. Keep a separate note of anything you cannot afford to lose.",
        ],
      },
      {
        heading: "Alerts are reminders, not a guaranteed real-time feed",
        paragraphs: [
          "When notifications are allowed, a favourite number can trigger an alert after it is found in published results. The alert depends on the device, browser or app notification permission, network availability and the result updating successfully.",
          "A delayed or missed notification does not change the official result. Open the result page to confirm what was published, especially before relying on an alert for any time-sensitive action.",
        ],
      },
      {
        heading: "A practical way to read historical statistics",
        paragraphs: [
          "Start with a clear question: how often did this exact number appear as a top prize for this game in this date range? Then widen the search only when it answers the question you intended to ask.",
          "Frequency charts and hot-number tables are summaries of collected data. They can help satisfy curiosity and expose data-entry problems, but lottery draws are designed to be random. Treat history as a record to inspect, not as a promise about what comes next.",
        ],
      },
    ],
  },
  {
    slug: "draw-day-results-checklist",
    title: "A Practical 4D Results Checklist for Draw Days",
    description: "A simple draw-day routine for checking schedules, following live publications, avoiding common misreads and confirming results with the official operator.",
    updated: "2026-12-17",
    readingMinutes: 6,
    dek: "A few consistent checks prevent most confusion around draw times, delayed figures and results that have not finished publishing.",
    sections: [
      {
        heading: "Before the draw: confirm the schedule",
        paragraphs: [
          "Different games do not all draw on the same days or at the same time. Open the MKT88 Draw Schedule 开彩时间表 before a draw and confirm the game you care about is listed for that day. Schedules can change around special draws or holidays, so an old screenshot is less reliable than the current schedule.",
          "Decide which result you actually need. Magnum 4D, Magnum Life and Magnum Jackpot Gold are separate products from the same operator. Sports Toto 4D, 5D, 6D and its jackpot games also publish different tables. Knowing the format in advance avoids reading the wrong row.",
        ],
      },
      {
        heading: "During the draw: let the publication finish",
        paragraphs: [
          "When a live draw begins, numbers can appear over time. A card may show a live status while some cells are still pending. Reading an incomplete board as final is the most common source of false alarms.",
          "Do not keep forcing a page to reload during the draw. A reload discards the page's current view and starts the request again, which can feel slower on a busy network. Allow the page to update and confirm that the status has moved to synced or an equivalent completed state.",
          "If one game looks slower than another, compare their dates rather than assuming an error. Operators and upstream result pages publish at different speeds, and each card may arrive independently.",
        ],
      },
      {
        heading: "After the draw: check the identifiers and the whole card",
        paragraphs: [
          "Confirm the game name, draw date and draw number first. Then read the 1st, 2nd and 3rd prizes, followed by the Special and Consolation tables. Look at each table heading instead of scanning all four-digit numbers as one list.",
          "For Da Ma Cai 3+3D, Sports Toto 5D or 6D, and any jackpot table, read the labels above each row. Six digits or a jackpot combination are not standard four-digit prize entries.",
          "If a game has a Partially Won or Won label, keep that label with the amount. A prize pool figure without its status can easily be misunderstood.",
        ],
      },
      {
        heading: "Check secondary formats and older draws separately",
        paragraphs: [
          "A format can publish later than the main 4D board. For example, a main game card may be complete while a jackpot pool or a secondary format is still waiting for a current figure. MKT88 leaves that value pending rather than showing a stale number.",
          "If the latest card is still a previous draw, its date will say so. Use Past Results 过去开彩 to browse by date, or Number History to look up one number across draws. Those tools answer different questions, so choose the one that matches what you need to verify.",
        ],
      },
      {
        heading: "Use alerts as a convenience and the official source as the authority",
        paragraphs: [
          "Saved numbers and reminders can make a page easier to scan, but alerts depend on a device being online and a result successfully updating. Verify the result page before acting on any alert.",
          "MKT88 is an independent information service. It does not sell tickets, accept bets, hold stakes or pay prizes. For claims and official confirmation, use the operator that issued the ticket.",
        ],
      },
      {
        heading: "Keep the habit simple and within your means",
        paragraphs: [
          "The healthiest way to use a results tool is to treat it as a reference: check the schedule, wait for the publication to finish, read the correct rows and verify anything important with the operator.",
          "If you play any lottery game, do so only where it is legal, only with money you can afford to lose, and for entertainment rather than as a source of income. MKT88 exists to make published results easier to read, not to encourage more play.",
        ],
      },
    ],
  },
];

export function getGuide(slug: string): Guide | undefined {
  return GUIDES.find((guide) => guide.slug === slug);
}

