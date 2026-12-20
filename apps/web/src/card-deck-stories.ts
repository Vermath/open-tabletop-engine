import type { CardSymbol, CustomCard } from "@open-tabletop/core";

export const storyPrompts = [
  "What first brought our characters together?",
  "Which small kindness changed somebody’s life?",
  "What arrived with the last caravan before winter?",
  "What did the innkeeper swear was true?",
  "What did we find tucked inside the map?",
  "What went wrong on our day off?",
  "What could bring us back to this town in ten years?",
  "What would we choose to protect, even at a cost?",
];

function story(symbol: CardSymbol, name: string, text: string): CustomCard {
  return { symbol, name, text, copies: 1 };
}

export const storyCards = [
  story("leaf", "The Pear Tree", "Its branches bear the initials of every visitor to the abandoned inn."),
  story("key", "A Spare Key", "A child presses it into your palm and whispers, “You’re late.”"),
  story("moon", "Second Tide", "Low water exposes a street of houses. One chimney still smokes."),
  story("eye", "The Portrait", "Someone has painted you into a wedding that took place a century ago."),
  story("star", "One Last Fare", "The old ferry takes a story in place of a coin."),
  story("sun", "The Baker", "Every morning a warm loaf waits on the doorstep of an empty house."),
  story("gem", "Blue Glass", "Hold the shard to your eye and you can see a forgotten path."),
  story("crown", "Festival King", "Whoever finds the copper crown must settle one quarrel before sunset."),
  story("sword", "A Bent Blade", "The town keeps it above the hearth in honor of a duel nobody fought."),
  story("flame", "The Signal", "After thirty silent winters the beacon across the valley burns again."),
  story("moon", "Night Market", "A stall sells lost things. Your favorite toy sits in the front row."),
  story("key", "Room Seven", "On the seventh night of the month an extra door appears on the landing."),
  story("eye", "The Stranger", "A traveler greets you by a nickname only your oldest friend knows."),
  story("leaf", "A Little Rain", "A cloud the size of a sheep follows a very grateful gardener home."),
  story("sun", "The Bell", "It rings at noon in every village, a minute earlier each day."),
  story("star", "A Letter Home", "Your own handwriting fills the page. The date is next spring."),
  story("sword", "Old Enemies", "Two retired rivals run a soup kitchen at the edge of the battlefield."),
  story("flame", "The Lantern", "Its light changes color whenever someone breaks a promise."),
  story("gem", "One Red Bead", "It rolls uphill, stopping at a different doorstep every evening."),
  story("crown", "A Royal Favor", "An unsigned pardon leaves a single blank for a name."),
  story("moon", "The Last Song", "At closing time the whole tavern sings a verse about your hometown."),
  story("leaf", "The Shortcut", "A line of mushrooms marks the quickest way to someone who misses you."),
  story("key", "The Postbox", "A brass slot in the cliff accepts letters addressed to the sea."),
  story("sun", "Market Day", "The busiest merchant has an empty cart and a queue around the square."),
];
