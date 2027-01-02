'use strict';
// The quote check (37c_QuoteCheck.js; audit finding 45). Flow 2's feedback
// quotes the student, and a quote the AI made up went out as theirs. Pins:
// which quotes the feedback credits to the student (made-up sentences,
// labelled by hand), what counts as found in the work, and the harvest: a
// quote not in the work is asked again once, then held for the teacher with
// the quotes listed, the first answer when the second can't be used or doesn't
// come in time; a release delivers it without the note; the student's work is
// never stored or logged; a doc that can't be read, a quote from the
// assignment, the off switch and the test fixture change nothing.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { loadGasFiles } = require('../harness/gas-sandbox');

const S = (f) => path.join(__dirname, '..', '..', 'cas-ccps', 'scripts', f);
const FILES = ['00_SharedConfig.js', '00r_RunRecord.js', '00f_SystemTextScreen.js', '00c_CentralLedgerShared.js', '00d_TeacherDashboardShared.js',
  '00e_StudentDashboardShared.js', '63_DocHeader.js', '03_QueueBridge.js', '06_StagingPipeline_Turnstile.js', '00k_FlowPause.js', '04_Form2_TurnInGate.js', '15b_StudioFlowPrompts_Flow2_Revised.js',
  '37b_Flow2Evidence.js', '37c_QuoteCheck.js', '32_CompetencyRubricImporter.js', '37_FlowInputBuilder.js', '00s_SafetyWords.js', '37d_ReadingCopy.js', '40b_NameFilter.js', '41c_WarmUpReadingLevel.js',
  '39e_ConsistencyProbe.js', '39g_HeldFeedback.js', '39h_HeldFeedbackRows.js', '43_DeployVersionMarker_CentralLedger.js', '68_LessonParts.js',
  '40_FlowPrompts.js', '54_StudentAssignments.js', '55b_LessonAssignmentData.js', '55c_Lessons.js', '25_WarmUpWriter.js',
  '41_WarmUpFlowBridge.js', '35_FlowPreflightAndCanary.js', '39_FlowFixtures.js', '64_LedgerCycle.js'].map(S);

// ── Which quotes are the student's ──────────────────────────────────────────

const { sandbox: words } = loadGasFiles(['00_SharedConfig.js', '39h_HeldFeedbackRows.js', '37c_QuoteCheck.js'].map(S), []);
const credited = (line) => [...words.creditedQuotes_(line)];

const CREDITED = [
  'You wrote “fans will pay more for a seat near the band,” which is a clear reason.',
  'COMPETENCY 1 -- MET You wrote "fans will pay more for a seat near the band" and that shows demand.',
  'Your slogan "Feel the roar all season" is strong and easy to remember.',
  'You explain the target market well when you say "teens who already follow the team online".',
  'The sentence “our price is lower than the movie theater” shows you compared two choices.',
  '“Our price is lower than the movie theater” is a good start.',
  'Replace "it is good for people" with "it saves a family of four about $30".',
  'Change your line "it is good for people" to "it saves a family about $30".',
  'Instead of "people will like it a lot," write "families will save about $30 a game."',
  'In Part 2 you said that "a sponsor pays for the space on the wall."',
  'Explain what you mean by "the vibe is better at our place".',
  'Go back to where you wrote "the vibe is better at our place" and add a number.',
  'Your answer says "the team should lower the price of parking" but gives no number.',
  'Good work naming the parts! “We sell a night out, not a seat” is the best line in your plan.',
  'You did not say why "fans would come back a second time" matters.',
  'COMPETENCY 2 -- PARTIALLY MET: Your work says "sponsors like big crowds" without a reason.',
  'Rewrite "the price is good for everybody" so it names a group.',
  'You showed strong thinking: "a rain date keeps the sponsor happy."',
  'You start with "do you want to sit in front," which hooks the reader.',
  'You opened your pitch with "do you want to sit in front," a strong hook.',
  'Your ad ends with "come out and bring the family tonight" and that is clear.',
  'Your slogan is not clear, but you wrote "teens will come for the music," which is.',
  'You did not explain your claim "fans will pay more for the music".',
  'In your opening, "teens will come for the music" grabs attention.',
  'Your line "teens will come for the music" would be stronger with a number.',
  'You said "teens will come for the music" but not why.',
  'Revise "teens will come for the music" to name an age group.',
  'Your third reason, "teens will come for the music," is your best one.',
  'You never say who "the people with the good seats" are.',
  'Add a number to your claim. "It is good for people everywhere" is too vague.',
  'Good detail. "Teens will come for the music" is clear in your answer.',
  'Your conclusion reads "buy it now because it is good" and stops there.',
  'Your title, "A night out for the whole town," fits.',
  'You used "return on investment for the sponsor" correctly.',
  'Look again at your slogan: "Feel the roar all season long."',
  'Fix the sentence "teens will come for the music because".',
  'You connected price to demand when you wrote that "a lower price fills more seats".',
  'Your answer states "a lower price fills more seats" without a source.',
  'Cut "it is good for people everywhere" and keep the rest.',
  'You make a clear claim with "a lower price fills more seats".',
  'You explained that your slogan means "everyone gets to be part of it".',
  'Your work says "a lower price fills more seats," so add a source.',
  // The student's words inside a request, or beside a "not".
  'You did not explain "fans spend more when the team is winning" with a reason.',
  'You did not support "fans spend more when the team is winning" with any numbers.',
  'You did not back up your claim that "fans spend more when the team is winning".',
  'You did not connect "fans spend more when the team is winning" to your price.',
  'You have not given a source for "fans spend more when the team is winning".',
  'Your slogan does not match the line "fans spend more when the team is winning" in your answer.',
  'Your work states a price, but it does not prove that "fans spend more when the team is winning".',
  'Not only did you write "fans spend more when the team is winning", you also gave a number.',
  'You never lost focus and wrote "fans spend more when the team is winning".',
  'You did not just list facts and wrote "fans spend more when the team is winning" to tie them.',
  'Revise your claim that "fans spend more when the team is winning" so it has a number.',
  'Strengthen your claim that "fans spend more when the team is winning" with a number.',
  'Expand on your statement that "fans spend more when the team is winning".',
  'Expand on your idea that "fans spend more when the team is winning".',
  'Fix the sentence that says "fans spend more when the team is winning" in your answer.',
  'Revise the sentence in your answer that says "fans spend more when the team is winning".',
  'Rewrite the line in your ad that reads "fans spend more when the team is winning".',
  'Change the line in your ad that says "fans spend more when the team is winning" to a full sentence.',
  'Change the part where you say "fans spend more when the team is winning" to a number.',
  'Revise the part of your answer where you say "fans spend more when the team is winning".',
  'You start strong and end with "fans spend more when the team is winning".',
  'You open with a clear hook and close with "fans spend more when the team is winning".',
  'You name the price and then support it with "fans spend more when the team is winning".',
  'You name the buyer, give a price, and back it up with "fans spend more when the team is winning".',
  'You name your target market and support it with "fans spend more when the team is winning".',
  'You needed a reason, and you gave one: "fans spend more when the team is winning".',
  'You do a good job without overselling when you say "fans spend more when the team is winning".',
  'Your ad does not waste words and says "fans spend more when the team is winning".',
  'You do not hedge: "fans spend more when the team is winning" is direct.',
  'Your price is missing. "Fans spend more when the team is winning" is a good reason, though.',
  'Your answer does not name a price. "Fans spend more when the team is winning" shows demand only.',
  'Explain your evidence. "Fans spend more when the team is winning" tells me what you think but not why.',
  'You never explain "fans spend more when the team is winning" in your answer.',
  'The quote "fans spend more when the team is winning" is another example of strong evidence you used.',
  '"Fans spend more when the team is winning" is one way you showed demand.',
  '"Fans spend more when the team is winning" is one example of a claim that you made without proof.',
  'You wrote "our crowd is loud and loyal every night" and then changed the topic.',
  'Rewrite the sentence where you wrote "our crowd is loud and loyal every night" so it has a number.',
  'Change "our crowd is loud and loyal every night" to a claim with a number.',
  'You did not finish your thought after "our crowd is loud and loyal every night" in Part 2.',
  'Your answer never proves "our crowd is loud and loyal every night" with a fact.',
  'Your ad opens with "our crowd is loud and loyal every night" and then lists the price.',
  'Use the same energy you showed in "our crowd is loud and loyal every night" for your ending.',
  'You did not say why "our crowd is loud and loyal every night" matters to a sponsor.',
  'Expand your idea that "our crowd is loud and loyal every night" with one fact.',
  'You added a price and closed with "our crowd is loud and loyal every night" at the end.',
  'Look at your second line, "our crowd is loud and loyal every night", and ask who it is for.',
  'Your opening, "our crowd is loud and loyal every night", does not name a buyer.',
  'You gave a clear reason when you wrote "our crowd is loud and loyal every night".',
  'Shorten your line "our crowd is loud and loyal every night" to five words.',
  'Your best reason is "our crowd is loud and loyal every night" because it names the fans.',
  'Your sentence "our crowd is loud and loyal every night" is missing a verb.',
  'Take your claim "our crowd is loud and loyal every night" and add a source.',
  'You repeat "our crowd is loud and loyal every night" three times.',
  'Keep your line "our crowd is loud and loyal every night". Add a price after it.',
  'You wrote a stronger line in Part 2: "our crowd is loud and loyal every night".',
  'You said what your plan needs: "our crowd is loud and loyal every night".',
  'You did not connect your claim "our crowd is loud and loyal every night" to the price.',
  'Add a price. "our crowd is loud and loyal every night" is a claim you made without one.',
  // A second list from the same reviewer, against the first version of the new rules.
  'Rewrite vague phrases in your pitch like "fans will buy more hot dogs on opening night" so they name a number.',
  'Replace general lines in your answer, like "fans will buy more hot dogs on opening night", with a fact.',
  'Strengthen your evidence for "fans will buy more hot dogs on opening night" with a number.',
  'Improve your reasoning for "fans will buy more hot dogs on opening night" by adding a source.',
  'Expand your support for "fans will buy more hot dogs on opening night" with one more fact.',
  'Fix the grammar in your line about food as well as "fans will buy more hot dogs on opening night".',
  'Revise your answer to match "fans will buy more hot dogs on opening night" with a price.',
  'You need a number behind "fans will buy more hot dogs on opening night".',
  'You need proof for "fans will buy more hot dogs on opening night" in your pitch.',
  'You need a reason for "fans will buy more hot dogs on opening night".',
  'Your claim needs proof for "fans will buy more hot dogs on opening night".',
  'Your pitch needs more than "fans will buy more hot dogs on opening night" to win a sponsor.',
  'Your answer needs a source after "fans will buy more hot dogs on opening night".',
  'A sponsor will wonder what "fans will buy more hot dogs on opening night" means in your pitch.',
  'One stronger line in your pitch is "fans will buy more hot dogs on opening night".',
  'A stronger part of your pitch is where you say "fans will buy more hot dogs on opening night".',
  'A clearer reason comes later in your answer: "fans will buy more hot dogs on opening night".',
  'Another better choice you made is "fans will buy more hot dogs on opening night".',
  'You did not give "fans will buy more hot dogs on opening night" a source.',
  'You do not give "fans will buy more hot dogs on opening night" any support in your pitch.',
  'You have not given "fans will buy more hot dogs on opening night" a number.',
  'You did not state "fans will buy more hot dogs on opening night" as a full sentence.',
  'You did not use "fans will buy more hot dogs on opening night" to lead into your price.',
  'You are missing a source for "fans will buy more hot dogs on opening night".',
  'Your line "fans will buy more hot dogs on opening night" shows demand.',
  'Explain your price more. "fans will buy more hot dogs on opening night" shows the demand side of your plan.',
  'State your price sooner. "fans will buy more hot dogs on opening night" shows demand, and that is a good start.',
  'You could add a source. "fans will buy more hot dogs on opening night" tells a sponsor what to expect.',
  'You should add a price. "fans will buy more hot dogs on opening night" makes a strong claim about demand.',
  'Your plan needs a price. "fans will buy more hot dogs on opening night" shows strong thinking about demand.',
  'Move your best line, "fans will buy more hot dogs on opening night", to the top.',
  'Your second reason was "fans will buy more hot dogs on opening night".',
  'In Part 2 you state that "fans will buy more hot dogs on opening night".',
  'Cut the part of your pitch that says "fans will buy more hot dogs on opening night".',
  'Remove a line like "fans will buy more hot dogs on opening night" from your pitch.',
  'You can build on "fans will buy more hot dogs on opening night" by naming a price.',
  'You should fix "fans will buy more hot dogs on opening night" in your pitch so it is a full sentence.',
  'Revise your opening sentence: "fans will buy more hot dogs on opening night" does not name a price.',
  'Fix your slogan: "fans will buy more hot dogs on opening night" is too vague.',
  'Add a number to your claim: "fans will buy more hot dogs on opening night" is too general.',
  'Support your reason: "fans will buy more hot dogs on opening night" has no source.',
  'Expand your answer: "fans will buy more hot dogs on opening night" is only one reason.',
  'Your claim needs a number: "fans will buy more hot dogs on opening night" is too general.',
  'Add a source to your second reason. "fans will buy more hot dogs on opening night" shows strong thinking about price.',
  'Change your reaction to "our crowd is loud and loyal every night".',
  'Revise your link to "our crowd is loud and loyal every night".',
  'Cut your answer down and get back to "our crowd is loud and loyal every night".',
  'You can say more about "our crowd is loud and loyal every night".',
  'You start your ad with "our crowd is loud and loyal every night".',
  'Your ad starts with "our crowd is loud and loyal every night".',
  'You needed "our crowd is loud and loyal every night".',
  'Your ad is missing a reason for "our crowd is loud and loyal every night".',
  'You did not add a source to "our crowd is loud and loyal every night".',
  'You did not say why "our crowd is loud and loyal every night".',
  'You did not have a source for "our crowd is loud and loyal every night".',
  'Your plan does not say where "our crowd is loud and loyal every night".',
  'Revise the line about price, "our crowd is loud and loyal every night".',
  'Improve the claim you end with, "our crowd is loud and loyal every night".',
  'You can start by fixing "our crowd is loud and loyal every night".',
  'You could end with the line you wrote in Part 1, "our crowd is loud and loyal every night".',
  'Rewrite the ending, "our crowd is loud and loyal every night", so it names a price.',
  'Support your reason, "our crowd is loud and loyal every night", with a survey.',
  'Your ending needs work: "our crowd is loud and loyal every night".',
  'What if your slogan kept "our crowd is loud and loyal every night" and added a price?',
  'Your work never proves "our crowd is loud and loyal every night".',
  'Your ad lacks proof for "our crowd is loud and loyal every night".',
  'A better part of your work is "our crowd is loud and loyal every night".',
  'One way your ad works is "our crowd is loud and loyal every night".',
  'Edit your last line, "our crowd is loud and loyal every night", for spelling.',
  'You never backed up "our crowd is loud and loyal every night".',
  'You can keep "our crowd is loud and loyal every night" as your ending.',
  'Your answer has not changed since "our crowd is loud and loyal every night".',
  'You said the ad needs "our crowd is loud and loyal every night".',
  'You wrote that the team needs "our crowd is loud and loyal every night".',
  'Your pitch says fans will wonder "our crowd is loud and loyal every night".',
  'You told the sponsor how about "our crowd is loud and loyal every night".',
  // From a second reviewer, aimed at the forms that leave a suggestion alone.
  'You did not explain "when the team wins the fans spend more on food".',
  'You have not explained "fans will pay more for the music" yet.',
  'One claim for your pitch is "fans will pay more for the music".',
  '"Cold water, warm hearts, loud fans" is a clever way to say it.',
  '"We keep fans cool and coming back" is a great way to put it.',
  '"Our bottle beats the heat every inning" is a strong way to say this, and it fits your audience.',
  'Improve the paragraph in your draft starting with "Fans need water because the sun is hot."',
  'Strengthen the sentence in your pitch beginning with "Our water is better than soda."',
  'Improve your third sentence, starting with "People like cold drinks."',
  'Replace the sentence in your ad beginning with "Buy our water today" so the hook is sharper.',
  'Revise your draft to add evidence to "fans will pay more for cold water."',
  'Revise your conclusion so it connects to "Fans deserve better than warm water."',
  'Rewrite your second claim so it is as specific as "Our bottle keeps water cold for six hours."',
  'Edit your ending so it has the same tone as "Beat the heat before it beats you."',
  'Rewrite your last sentence so it ties to "We care about every fan."',
  'Tighten your pitch so it stays true to "Cold water for a hot game."',
  'Your second sentence has a word missing: "Our water the coldest in the league."',
  'Your opening line has a verb missing: "Fans thirsty by the third inning."',
  'You have a comma missing: "When fans are hot they buy water."',
  'You wrote that most concession stands are missing "a cheap way to stay cool."',
  'You explained that other brands lack "a design kids want to carry."',
  'You said the competitor does not include "a free refill with every bottle."',
  'You explained that soda does not have "the same cooling power as our water."',
  'You pointed out that the old label never mentions "how much sugar is inside."',
  'You said the label does not show "how cold the water stays."',
  'You wrote that the team store doesn\'t have "anything cheap for little kids."',
  'You wrote that your stand needs "two workers on every game day."',
  'You explained that your product needs "a price that families can afford."',
  'You said it needs "a bright color so fans notice."',
  'You wrote that you need "a cooler, ice, and a sign."',
  'Your pitch explains that fans will wonder "where did the cold water go."',
  'You explained that a brand can improve the game with "free water stations by every gate."',
  'You said coaches can support the team with "cold water during every practice."',
  'You wrote that we can start with "a small booth near gate three."',
  'You described how fans can finish with "a free refill on the way out."',
  'You wrote that with this bottle you can say "goodbye to warm water forever."',
  'You explained that workers can change the sign to "sold out until next inning."',
  'You said a fan can turn the empty bottle into "a souvenir they keep forever."',
  'One way to improve: right now your headline is "Water is good for you."',
  'Here\'s one way to improve your pitch: the strongest line is "Fans remember who kept them cool."',
  'Another way to strengthen this: your weakest reason is "it tastes better than others."',
  'Expand on a line like "Fans love it because it works" so your reader sees why.',
  'Expand a claim like "our water is the best" to show your reader the proof.',
  'You included a line that says "Cold water is a right, not a luxury."',
  'You did not say "we are the best" and stop there; you gave a number.',
  'Your ad does more than say "buy this bottle right now."',
  'Your slogan "Sip cool, cheer loud, stay longer" is memorable.',
  'Your claim that "fans spend more when they are cool" is well supported.',
  'The phrase "hot fans leave the game early" shows you know your audience.',
  'You identified the audience as "parents with little kids at day games."',
  'Fix the spelling in your sentence "Our watter is the coldist around."',
  'Revise your closing line, "Please buy our water it is good."',
  'Cut your second paragraph after "Fans want to be cool."',
  'Your response opens with "Imagine sitting in the sun for three hours."',
  'Edit the run-on in your pitch: "Fans are hot they want water they buy it."',
  'Shorten the sentence in your ad, from "Our water" down to "in the whole stadium today."',
  'Trim your hook, which runs from the greeting to "that is why you need water."',
  'You can say more about "fans who bring their own bottles."',
  'Your plan is specific as well as "cheap enough for a family of four."',
  '"Stay cool, stay loud, stay hydrated" is a fun way to say it.',
  '"Our fans deserve cold water now" is a direct way to put it, and it works.',
  '"Fans leave early when it is hot" is a clear way to say that.',
  'Revise your conclusion to connect to "Fans deserve better than warm water."',
  'Edit your second paragraph to add a number to "most people buy a drink."',
  'Revise your ad to add a reason to "our stand is the best one."',
  'Rewrite your last line so it is as strong as "Every seat feels like the front row."',
  'Strengthen the paragraph in your response starting with "The first problem is the heat."',
  'Improve your closing by keeping the same voice you had with "We play for you."',
  'Your last sentence has a word missing: "Fans will the cold water."',
  'Your sentence has the subject missing: "Is cheaper than the store across the street."',
  'You explained that the store across the street does not have "ice cold water for one dollar."',
  'You wrote that soda drinkers are missing "real energy that lasts all game."',
  'You noted that your booth needs "two volunteers and a cooler."',
  'Your response says it needs "more shade near the bleachers."',
  'One way to improve your ad: your opening is "Do you like water."',
  'Here is one way to fix your pitch: your main claim is "water is healthy for everyone."',
  'Your answer explains how you can start with "one free bottle for every kid."',
  'You describe how the team can open the game with "a free water toss to the crowd."',
  'Your strongest line is "We keep the crowd cool and the game hot."',
];
const LEFT_ALONE = [
  'Add a sentence such as "Fans aged 13 to 17 buy because their friends go."',
  '1. Explain your price. For example, "We charge $12 because a movie costs $15."',
  'You could say "Our fans choose us because parking is free."',
  'Try starting with "The biggest problem for fans is parking."',
  'Ask yourself "why would a fan pay this much for parking?"',
  'The goal asks you to "explain how price changes what people want to buy".',
  'Where you wrote about price, you could add "This is 20% less than last year."',
  'Include the words "return on investment for the sponsor" in your next draft.',
  'You used the term "target market" well.',
  'It would help to say "This costs $4 per fan per game" so your reader can check it.',
  'Next time, write one line like "I checked my numbers twice before I sent it."',
  'You could make this stronger. For instance, "A sponsor wants people to see its name."',
  'Make your ending stronger with "Come for the game, stay for the show tonight."',
  "You wrote 'fans want more for less money' in Part 1.", // single marks: not told from an apostrophe
  'The stage is 6\'2" tall and you said "the crowd can see it from the back".', // marks that don't pair
  'A stronger version might be "Families pay less here than at the movies."',
  'To meet this, show the math: "50 seats times $10 is $500 for the night."',
  // New words for the student, and words the feedback says aren't there.
  'Change your slogan to "Feel the roar all season long."',
  'Revise your claim to say "Fans aged 13 to 17 buy because their friends go."',
  'Rewrite your opening so it says "Families save thirty dollars a game with us."',
  'Rewrite your last sentence as "Families save thirty dollars a game with us."',
  'Update your ending to "Buy before Friday and save ten dollars."',
  'Turn your idea into one clear sentence: "Our pass saves a family money."',
  'Your next sentence can be "This helps because parking is free on weekdays."',
  'Replace your current slogan with "Feel the roar all season long."',
  'Fix your second sentence to read "We chose radio because fans drive to games."',
  'Your answer has a price but no reason. A reason sounds like "It is lower than a movie ticket."',
  'Give your reader a reason, for instance "It is lower than a movie ticket."',
  'Improve your hook with "Do you want front row seats for free?"',
  'Your work does not yet explain "how price changes what people want to buy" in your own words.',
  'You did not include "a call to action for the target market" yet.',
  'You have not named a sponsor. You wrote about fans, and next "the sponsor pays for the wall space" would fit.',
  'Your slogan could be shorter. "Loud nights, low prices for all" fits on a shirt.',
  'Add a reason to your price. "Our seats cost less than a movie ticket" would work.',
  'Edit your claim so that it reads "Teens buy because their friends already go."',
  'Swap your ending for "Bring your friends and save five dollars tonight."',
  'What if your slogan was "Loud nights, low prices for all"?',
  'How about "Loud nights, low prices for all" as your slogan?',
  'A stronger version of your slogan is "Loud nights, low prices for all."',
  'You need a line that says "This pass saves a family thirty dollars."',
  'Your plan still needs "a reason the sponsor would say yes to this".',
  'Your plan is missing "a reason the sponsor would say yes to this".',
  "Your answer doesn't explain \"why the price changes on game day\" yet.",
  'Start your ad with "Do you want front row seats for free?"',
  'Then end your pitch with "Buy tonight and save five dollars a seat."',
  'Support your claim with "Our survey shows 40 of 50 fans agree."',
  'You can say "This pass saves a family thirty dollars a game."',
  'Turn "it is good" into "it saves a family of four thirty dollars".',
  'Your reader will wonder "how much does parking cost on game day"',
  'Your next line can start "Because parking is free on weekdays, fans"',
  'Tighten your title to "A Night Out for Less Than a Movie".',
  'To fix this, change your first line to "Families save thirty dollars a game."',
  'Rephrase it as "Families save thirty dollars a game with us."',
  'Your work never mentions "the cost of parking on game day".',
  'Give your slogan a benefit, like "Loud nights, low prices for all."',
  'Your conclusion needs a call to action such as "Buy tonight and save five dollars."',
  'Consider "Loud nights, low prices for all" for your slogan.',
  'You might open with "Do you want front row seats for free?"',
  'Here is a stronger version of your slogan: "Feel the roar and save ten dollars."',
  'Here is one idea for your slogan: "Feel the roar and save ten dollars."',
  'A stronger slogan is "Feel the roar and save ten dollars."',
  'Change your slogan from "Feel the roar" to "Feel the roar and save ten dollars."',
  'Try a new slogan: "Feel the roar and save ten dollars."',
  'Your slogan needs work. A better one is "Feel the roar and save ten dollars."',
  'Your slogan is too short. One option is "Feel the roar and save ten dollars."',
  'Explain why your price works: "Our seats cost less than a movie for four people."',
  'Finish the sentence "Our seats cost less than a movie because" to show your reason.',
  'Write your slogan again. This time say "Feel the roar and save ten dollars."',
  'Next, tell your reader "Our seats cost less than a movie for four people."',
  'Go further than "good price" and write "Our seats cost less than a movie for four people."',
  'Combine your two ideas: "Our seats cost less than a movie, so families can come more."',
  'Your goal for next time is "I can explain how price changes demand".',
  'Rewrite it so it says "our crowd is loud and loyal every night" instead.',
  'You could end your ad with "our crowd is loud and loyal every night" to finish strong.',
  'Add one line: "our crowd is loud and loyal every night".',
  'You should change your title to "our crowd is loud and loyal every night".',
  'Give the sponsor a reason, such as "our crowd is loud and loyal every night".',
  'Close with a call to action like "our crowd is loud and loyal every night".',
  'Here is a clearer way to say it: "our crowd is loud and loyal every night".',
  'A stronger ending is "our crowd is loud and loyal every night".',
  'You might write "our crowd is loud and loyal every night" to show demand.',
  'Make it specific: "our crowd is loud and loyal every night".',
  'You did not include "our crowd is loud and loyal every night" or any other proof.',
  'Your ad does not say "our crowd is loud and loyal every night" or anything like it.',
  'Try "our crowd is loud and loyal every night" as your first line.',
  'Next, change your last line to "our crowd is loud and loyal every night".',
  'Rewrite your claim as "our crowd is loud and loyal every night".',
  'You could add a sentence that says "our crowd is loud and loyal every night".',
  'Your title could be "our crowd is loud and loyal every night".',
  'Put the benefit first: "our crowd is loud and loyal every night".',
  'Improve your ending with "our crowd is loud and loyal every night".',
  'For example, "our crowd is loud and loyal every night" would show who is buying.',
  'You can add a line like "our crowd is loud and loyal every night".',
  'Another option is "our crowd is loud and loyal every night".',
  'Tell the reader "our crowd is loud and loyal every night" in one line.',
  'Sharpen your slogan to "our crowd is loud and loyal every night".',
  'You could write a new opening, such as "our crowd is loud and loyal every night".',
  'Your next draft should say "our crowd is loud and loyal every night".',
  'Turn your notes into a claim like "our crowd is loud and loyal every night".',
  'Try to use "our crowd is loud and loyal every night" in your opening.',
  'Give your sponsor a promise, like "fans will buy more hot dogs on opening night".',
  'Your closing would be stronger as "fans will buy more hot dogs on opening night".',
  'Swap your closing line for "fans will buy more hot dogs on opening night".',
  'Rework your headline so it reads "fans will buy more hot dogs on opening night".',
  'Consider this for your headline: "fans will buy more hot dogs on opening night".',
  'Here is a sample ending for your pitch: "fans will buy more hot dogs on opening night".',
  'Here is a possible headline for your ad: "fans will buy more hot dogs on opening night".',
  'You could tell your sponsor "fans will buy more hot dogs on opening night".',
  'Go back and add this to your pitch: "fans will buy more hot dogs on opening night".',
  'One way to fix your ending: "fans will buy more hot dogs on opening night".',
  'One possible headline for your ad: "fans will buy more hot dogs on opening night".',
  'Then add your proof: "fans will buy more hot dogs on opening night".',
  'Your pitch does not mention "fans will buy more hot dogs on opening night" or any other result.',
  'You left out the result. "fans will buy more hot dogs on opening night" would work well in your pitch.',
  'To meet this goal, your ending needs a result like "fans will buy more hot dogs on opening night".',
  'Rather than a question, end your pitch with a promise: "fans will buy more hot dogs on opening night".',
  'Show your sponsor the result: "fans will buy more hot dogs on opening night".',
  'Consider ending your pitch with "fans will buy more hot dogs on opening night".',
  'A version of your claim with a number might be "fans will buy more hot dogs on opening night".',
  'Change your ending to "our crowd is loud and loyal every night".',
  'You could change the title to "our crowd is loud and loyal every night".',
  'Rewrite your last line to say "our crowd is loud and loyal every night".',
  'Close your pitch with "our crowd is loud and loyal every night".',
  'Your answer still needs "our crowd is loud and loyal every night".',
  'You can write "our crowd is loud and loyal every night".',
  'How about "our crowd is loud and loyal every night"?',
  'Your work does not mention "our crowd is loud and loyal every night".',
  'Here is a clearer version of your claim: "our crowd is loud and loyal every night".',
  'Add another reason like "our crowd is loud and loyal every night".',
  'Shorten your title to "our crowd is loud and loyal every night".',
  'Make it shorter: "our crowd is loud and loyal every night".',
];
// Suggestions the check can't tell from the student's words, so it looks for them:
// a false alarm costs one more ask, and the first answer is kept meanwhile.
const SUGGESTED_BUT_CHECKED = [
  'Your work has not shown "a clear link between price and demand" yet.',
  'Expand your answer with a sentence like "This costs less than a movie for four."',
  'Revise your price section. "We charge $12 because a movie costs $15" is one way to do it.',
  'You left out a price. "Each seat is twelve dollars on weekdays" is one way to say it.',
  'Update your second paragraph so it says "We picked radio because fans drive."',
  'You have a good start, but you have not shown "how the sponsor makes its money back".',
  'Remove your extra words so your slogan is "Feel the roar and save ten dollars."',
  'Strengthen your conclusion: "Buy before Friday and save ten dollars."',
  '2. Task Requirement 3: Your slogan needs a benefit. "Feel the roar all season long" tells fans what they get.',
  'You could add a benefit to your slogan: "Feel the roar and save ten dollars."',
  'For example, change your ending: "Feel the roar and save ten dollars."',
  'Give your customer a reason: "Feel the roar and save ten dollars."',
  'You need one more sentence: "Our seats cost less than a movie for four people."',
  'Add one more sentence to your answer: "Our seats cost less than a movie for four people."',
  'One sentence that would help your answer: "Our seats cost less than a movie for four people."',
  'Change your claim. "Our seats cost less than a movie for four people" is stronger.',
  'Rewrite your claim using "Our seats cost less than a movie for four people."',
  'Rewrite your claim this way: "Our seats cost less than a movie for four people."',
  'Reword your answer using a because statement: "Our seats cost less because parking is free."',
  'Include your price in your answer: "Our seats cost less than a movie for four people."',
  'Name your buyer in your opening: "Teens who follow the team online will come first."',
  'State your price in your opening line: "Teens pay five dollars for a front row seat."',
  'Use a number in your claim: "Four of five fans said they would come back."',
  'Put your price first in your title: "Five Dollar Nights at the Arena Downtown."',
  'Create a stronger hook for your opening: "Do you want front row seats for five dollars"',
  'Reword your reason using "our crowd is loud and loyal every night".',
  'Your slogan needs energy. "our crowd is loud and loyal every night" gives fans a reason to come.',
  'A good next step for your pitch is to write "fans will buy more hot dogs on opening night".',
  'Your pitch never tells the sponsor "fans will buy more hot dogs on opening night".',
  'Let your sponsor see the result: "fans will buy more hot dogs on opening night".',
  'Turn your notes into one sentence: "our crowd is loud and loyal every night".',
];

test('the quotes the feedback credits to the student, and the ones it suggests', () => {
  assert.deepEqual(CREDITED.filter((l) => credited(l).length !== 1), []);
  assert.deepEqual(SUGGESTED_BUT_CHECKED.filter((l) => credited(l).length !== 1), []);
  // a suggestion says nothing about the quote after it
  assert.deepEqual(credited('Change your slogan to "Kids eat free on Sundays here." "Our crowd is loud every night" is your best line.').slice(-1), ['Our crowd is loud every night']);
  assert.deepEqual(LEFT_ALONE.filter((l) => credited(l).length), []);
  assert.deepEqual(credited('You wrote "tickets sell out every spring" and "the band is local to us" in Part 2.'),
    ['tickets sell out every spring', 'the band is local to us']);
  assert.deepEqual(credited('Change "it is good for people" so it says "it saves a family thirty dollars a game."'), ['it is good for people']);
  assert.deepEqual(credited('Change your line "it is good for people" to "it saves a family about $30".'), ['it is good for people']);
});

test('found: the same words in order, with a fixed typo, a cut or other marks; not a new claim or a changed number', () => {
  const work = words._qcWords_("Our fans dont like waiting in line becuase it takes to long. We will sell a family pack, four tickets for " +
    "$1,000.50 and free parking. My slogan is Feel The Roar - all season long! Teens who follow the team online buy first.");
  const found = (q) => words._qcFound_(q, work);
  for (const q of ['fans don’t like waiting in line because it takes too long', 'Feel the roar all season long', 'We will sell a family pack … and free parking',
    'four tickets for $1,000.50', '[Our] fans don\'t like waiting', 'teens who already follow the team online buy first']) assert.equal(found(q), true, q);
  assert.equal(words._qcFound_('my ad will show at 7 pm on Friday', words._qcWords_('my add will show at 7pm on friday')), true, 'a time, spaced by the AI');
  for (const q of ['fans love the loud music and the bright lights', 'our fans will always come back next season', 'sell a family bundle with free snacks',
    'waiting in line takes forever', 'four tickets for $1,200.50', 'a family pack … with a free hat for kids']) assert.equal(found(q), false, q);
});

// ── The harvest ─────────────────────────────────────────────────────────────

const MIN = 60 * 1000;
const NOW = Date.UTC(2026, 10, 16, 15, 0, 0); // Monday 10:00 in New York
const TEACHER = 'teacher@example.invalid';
const STUDENT = 'student@example.invalid';
const CONFIG = 'CAS-TEST-L01';
const WORK = 'Our price is lower than the movie theater so familys can come more. zebra lantern private thought.';
const REAL = 'You wrote "our price is lower than the movie theater so families can come more," a clear reason.';
const MADE_UP = 'You wrote "our sponsor will pay for every single seat in the arena," a clear reason.';
const output = (line) => 'Your Campaign Pitch for the Marketing Director is clear.\n' + line + '\n[SYSTEM: APPROVED]\n[SUGGESTED_SCORE: 3]\n' +
  '[MILESTONE_OUTCOMES: {"1":"MET","2":"MET","3":"MET","4":"MET"}]';

function setup(props = {}) {
  const logs = [];
  const env = loadGasFiles(FILES, ['buildFlowInputRows', 'harvestFlowInputResults', 'heldFeedbackRows_', 'releaseHeldRows_', 'installFlow2Fixture',
    'FI', 'FI_REARM_AFTER_MS', 'TURNSTILE_STALE_MS', 'LEDGER', 'quoteCheckCounts_', 'BRIDGE_RESPONSE_MARKER',
    'bridgeQueue', 'backPropagateCompletions'], { Logger: { log: (m) => logs.push(String(m)) } });
  const sb = env.sandbox;
  const x = env.exported;
  const clock = { ms: NOW };
  const RealDate = sb.Date;
  sb.Date = class extends RealDate {
    constructor(...a) { if (a.length) super(...a); else super(clock.ms); }
    static now() { return clock.ms; }
    static [Symbol.hasInstance](v) { return v instanceof RealDate || (v && typeof v.getTime === 'function'); }
  };
  sb.MailApp.sendEmail = () => {};
  const ss = sb.SpreadsheetApp.create('Central Ledger');
  const p = sb.PropertiesService.getScriptProperties();
  p.setProperty('CENTRAL_LEDGER_SS_ID', ss.getId());
  p.setProperty('ADMIN_SS_ID', ss.getId());
  Object.entries(props).forEach(([k, v]) => p.setProperty(k, v));

  const doc = sb.DocumentApp.create('Student Doc');
  ['── FEEDBACK ──', '[No feedback yet.]', '── END FEEDBACK ──', x.BRIDGE_RESPONSE_MARKER, WORK]
    .forEach((line, i) => (i ? doc.getBody().appendParagraph(line) : doc.getBody().setText(line)));
  const fileId = doc.getId();
  ss.insertSheet('ReviewQueue').appendRow(['Timestamp', 'GoogleID', 'FileID', 'ConfigID', 'StudentText', 'Status']);
  ss.getSheetByName('ReviewQueue').appendRow([new Date(NOW - 2 * MIN), STUDENT, fileId, CONFIG, '', 'STAGED']);
  ss.insertSheet('STAGING_PIPELINE').appendRow(['Timestamp', 'QueueRowRef', 'StudentFileID', 'ConfigID', 'TeacherEmail', 'Status']);
  ss.getSheetByName('STAGING_PIPELINE').appendRow([new Date(NOW - MIN), '2', fileId, CONFIG, TEACHER, 'IN_PROCESS']);
  const ledger = ss.insertSheet('Ledger');
  ledger.appendRow(new Array(27).fill('h'));
  const row = new Array(27).fill('');
  row[x.LEDGER.GOOGLE_ID] = STUDENT; row[x.LEDGER.CONFIG_ID] = CONFIG; row[x.LEDGER.FILE_ID] = fileId;
  row[x.LEDGER.TEACHER_EMAIL] = TEACHER; row[x.LEDGER.STATUS] = 'STAGED';
  ledger.appendRow(row);
  ss.insertSheet('CompetencyEvidence');
  ss.insertSheet('MatrixRegistry').appendRow(['TeacherName', 'TeacherEmail', 'MatrixSsId', 'Created']);
  ss.getSheetByName('MatrixRegistry').appendRow(['Teacher', TEACHER, 'matrix-1', new Date()]);
  const matrix = sb.SpreadsheetApp.create('Teacher Matrix');
  sb.SpreadsheetApp._registry.set('matrix-1', matrix);
  const tm = matrix.insertSheet('TeacherMatrix');
  tm.appendRow(new Array(20).fill('h'));
  const r = new Array(20).fill('');
  Object.assign(r, { 0: CONFIG, 1: 'Campaign Pitch', 2: 'Tier 1', 3: 'Marketing Director', 4: 'Name the price', 5: 'Name the buyer',
    6: 'I can explain why a lower price brings more buyers to a game', 7: 'Name the seller', 8: 'Definition of done.', 15: 'COMP-1', 16: 'COMP-2', 17: 'COMP-3', 18: 'COMP-4' });
  tm.appendRow(r);
  x.buildFlowInputRows();

  const fi = ss.getSheetByName('FlowInput');
  const cell = (col) => fi.getRange(2, x.FI[col] + 1).getValue();
  return { sb, x, ss, doc, logs, clock, ledger, props: p, cell,
    // Studio's answer, then the harvest a minute later.
    answer(line) {
      fi.getRange(2, x.FI.GEMINI_FULL_OUTPUT + 1).setValue(output(line));
      fi.getRange(2, x.FI.READY_STATUS + 1).setValue('EVALUATED');
      clock.ms += MIN;
      x.harvestFlowInputResults();
    },
    again() { clock.ms += MIN; x.buildFlowInputRows(); assert.equal(cell('READY_STATUS'), 'READY', 'the builder asks again'); },
    delivered: () => doc.getBody().getText().includes('Campaign Pitch'),
    // Every cell of every tab, the properties and the log, for "nothing kept".
    everything: () => ss.getSheets().map((s) => (s.getLastRow() ? JSON.stringify(s.getDataRange().getValues()) : '')).join('\n') +
      JSON.stringify(p.getProperties()) + logs.join('\n') };
}

test('a real quote, typo fixed, goes straight to the student', () => {
  const w = setup();
  w.answer(REAL);
  assert.equal(w.cell('READY_STATUS'), 'HARVESTED');
  assert.equal(w.delivered(), true);
  assert.deepEqual({ ...w.x.quoteCheckCounts_() }, {});
});

test('a made-up quote: asked once more, then held with the quote named; a good second answer is delivered', () => {
  const w = setup();
  w.answer(MADE_UP);
  assert.equal(w.delivered(), false);
  assert.equal(w.cell('READY_STATUS'), '', 're-armed');
  assert.equal(w.cell('GEMINI_FULL_OUTPUT'), '');
  assert.ok(w.logs.some((l) => /quotes words the work doesn't have/.test(l)), 'the reason, in the log');
  w.again();
  w.answer(MADE_UP);
  assert.equal(w.delivered(), false);
  assert.equal(w.cell('READY_STATUS'), 'HELD');
  assert.deepEqual([...w.sb.heldQuotes_(w.cell('GEMINI_FULL_OUTPUT'))], ['our sponsor will pay for every single seat in the arena,']);
  assert.equal(w.sb.resultHalves_(w.cell('GEMINI_FULL_OUTPUT')).words.includes('QUOTES_NOT_FOUND'), false, 'not in the words the teacher edits');
  assert.equal(w.ledger.getRange(2, w.x.LEDGER.LAST_RESULT + 1).getValue(), '');
  assert.deepEqual({ ...w.x.quoteCheckCounts_() }, { '2026-11-16': 2 });

  const good = setup();
  good.answer(MADE_UP);
  good.again();
  good.answer(REAL);
  assert.equal(good.cell('READY_STATUS'), 'HARVESTED');
  assert.equal(good.delivered(), true);
  assert.equal(good.cell('FIRST_ANSWER'), '');
});

test('long feedback is read quickly', () => {
  for (const t of ['change your slogan to '.repeat(4000) + '"a b c d e"', 'You did not '.repeat(6000) + '"a b c d e"', '"a b c d" '.repeat(1500), ' '.repeat(60000) + '"a b c d e"']) {
    const t0 = Date.now();
    credited(t);
    assert.ok(Date.now() - t0 < 1500, JSON.stringify(t.slice(0, 25)) + ' took ' + (Date.now() - t0) + ' ms');
  }
});

// ── The second answer can't be used ─────────────────────────────────────────

const QUOTE = 'our sponsor will pay for every single seat in the arena,';
const staging = (w) => w.ss.getSheetByName('STAGING_PIPELINE').getRange(2, 6).getValue();
// Studio's write, then the harvest a minute later.
const write = (w, text) => {
  const fi = w.ss.getSheetByName('FlowInput');
  fi.getRange(2, w.x.FI.GEMINI_FULL_OUTPUT + 1).setValue(text);
  fi.getRange(2, w.x.FI.READY_STATUS + 1).setValue('EVALUATED');
  w.clock.ms += MIN;
  w.x.harvestFlowInputResults();
};
const firstIsHeld = (w, why) => {
  assert.equal(w.cell('READY_STATUS'), 'HELD', why);
  assert.equal(staging(w), 'HELD', why);
  assert.equal(w.delivered(), false, why);
  assert.deepEqual([...w.sb.heldQuotes_(w.cell('GEMINI_FULL_OUTPUT'))], [QUOTE], why);
  assert.match(w.sb.resultHalves_(w.cell('GEMINI_FULL_OUTPUT')).words, /Campaign Pitch for the Marketing Director is clear/, why);
};

test('asked again, and the second answer is empty, broken or never read the work: the first one waits for the teacher', () => {
  const second = { empty: '', 'no result line': 'Your Campaign Pitch is good. [SYSTEM: APPROVED]', 'says it could not read': output('I cannot access the document.') };
  for (const [why, text] of Object.entries(second)) {
    const w = setup();
    w.answer(MADE_UP);
    assert.match(w.cell('FIRST_ANSWER'), /QUOTES_NOT_FOUND/, 'kept while the AI is asked again');
    w.again();
    write(w, text);
    firstIsHeld(w, why);
    // Released, it is delivered, and the copy goes.
    const fi = w.ss.getSheetByName('FlowInput');
    w.sb.releaseHeldRows_(fi, [2]);
    w.clock.ms += MIN;
    w.x.harvestFlowInputResults();
    assert.equal(w.cell('READY_STATUS'), 'HARVESTED', why);
    assert.equal(w.delivered(), true, why);
    assert.equal(w.cell('FIRST_ANSWER'), '', why);
  }
});

// The lane (06) times a submission out 12 minutes after it entered, here a minute before NOW.
const laneEnds = (w) => { w.clock.ms = Math.max(w.clock.ms, NOW + 11 * MIN + 1000); };

test('no second answer before the lane times out: the first one waits instead', () => {
  const w = setup();
  w.answer(MADE_UP);
  w.again();
  w.clock.ms = NOW + 10 * MIN;
  w.x.buildFlowInputRows();
  assert.equal(w.cell('READY_STATUS'), 'READY', 'a second answer can still come');
  assert.equal(w.x.FI_REARM_AFTER_MS, w.x.TURNSTILE_STALE_MS, 'the builder and the lane count the same 12 minutes');
  laneEnds(w);
  w.x.buildFlowInputRows();
  firstIsHeld(w, 'no answer');
  // The second answer comes late after all: a good one goes to the student, a bad one changes nothing.
  write(w, 'nothing useful');
  firstIsHeld(w, 'late and unusable');
  write(w, output(REAL));
  assert.equal(w.cell('READY_STATUS'), 'HARVESTED');
  assert.equal(w.delivered(), true);
  assert.equal(w.cell('FIRST_ANSWER'), '');
});

test('the lane times out just before the second ask, or as the first answer lands: the first one waits', () => {
  const cleared = setup();
  cleared.answer(MADE_UP);
  laneEnds(cleared);
  cleared.x.buildFlowInputRows();
  firstIsHeld(cleared, 'cleared, not yet asked again');

  const late = setup();
  laneEnds(late);
  late.ss.getSheetByName('STAGING_PIPELINE').getRange(2, 6).setValue('ERROR_TIMEOUT'); // 06, earlier in the same cycle
  late.answer(MADE_UP);
  firstIsHeld(late, 'no time to ask again');
});

test('held, and a second answer with its own made-up quote lands: the one the teacher may have open stays', () => {
  const w = setup();
  w.answer(MADE_UP);
  w.again();
  laneEnds(w);
  w.x.buildFlowInputRows();
  write(w, output('You wrote "the mayor will hand out golden tickets at halftime," a clear reason.'));
  firstIsHeld(w, 'still the first');
});

test('renumbered staging: the held row is found again, and released feedback finishes it', () => {
  for (const status of ['IN_PROCESS', 'ERROR_TIMEOUT']) {
    const w = setup();
    w.answer(MADE_UP);
    if (status === 'IN_PROCESS') w.again();
    const stg = w.ss.getSheetByName('STAGING_PIPELINE');
    const row = stg.getRange(2, 1, 1, 5).getValues()[0].concat(status);
    // An older submission of the same work, which had timed out, sits above it now.
    stg.getRange(2, 1, 1, 6).setValues([[new Date(NOW - 99 * MIN), '9', 'another-file', 'CAS-OTHER', TEACHER, 'COMPLETE']]);
    stg.appendRow([new Date(NOW - 60 * MIN), '8'].concat(row.slice(2, 5), 'ERROR_TIMEOUT'));
    stg.appendRow(row);
    if (status === 'IN_PROCESS') write(w, '');
    else { laneEnds(w); w.x.buildFlowInputRows(); }
    assert.deepEqual([w.cell('READY_STATUS'), stg.getRange(4, 6).getValue()], ['HELD', 'HELD'], status);
    w.sb.releaseHeldRows_(w.ss.getSheetByName('FlowInput'), [2]);
    w.clock.ms += MIN;
    w.x.harvestFlowInputResults();
    assert.equal(w.delivered(), true, status);
    assert.deepEqual(stg.getRange(2, 6, 3, 1).getValues().map((r) => r[0]), ['COMPLETE', 'ERROR_TIMEOUT', 'COMPLETE'], status);
  }
});

test('newer work of the same student is not this submission: a late, unusable second answer holds nothing', () => {
  const w = setup();
  w.answer(MADE_UP);
  w.again();
  w.ss.getSheetByName('STAGING_PIPELINE').getRange(2, 6).setValue('ERROR_TIMEOUT');
  w.ss.getSheetByName('ReviewQueue').getRange(2, 6).setValue('ERROR_TIMEOUT');
  w.clock.ms += 15 * MIN;
  w.ss.getSheetByName('STAGING_PIPELINE').appendRow([new w.sb.Date(), '3', w.cell('STUDENT_FILE_ID'), CONFIG, TEACHER, 'IN_PROCESS']);
  write(w, '');
  assert.equal(w.cell('READY_STATUS'), 'ERROR_EMPTY_OUTPUT');
  assert.notEqual(w.ss.getSheetByName('STAGING_PIPELINE').getRange(3, 6).getValue(), 'HELD');
});

test('a late answer to closed work is held on its own staging row, never on the newer submission', () => {
  const w = setup();
  const fi = w.ss.getSheetByName('FlowInput'), stg = w.ss.getSheetByName('STAGING_PIPELINE');
  fi.getRange(2, w.x.FI.REARMS + 1).setValue(2); // asked as often as it may be
  stg.getRange(2, 6).setValue('ERROR_TIMEOUT');
  w.ss.getSheetByName('ReviewQueue').getRange(2, 6).setValue('ERROR_TIMEOUT');
  w.clock.ms += 40 * MIN;
  stg.appendRow([new w.sb.Date(), '3', w.cell('STUDENT_FILE_ID'), CONFIG, TEACHER, 'IN_PROCESS']);
  write(w, output(MADE_UP));
  assert.equal(w.cell('READY_STATUS'), 'HELD');
  assert.deepEqual(stg.getRange(2, 6, 2, 1).getValues().map((r) => r[0]), ['HELD', 'IN_PROCESS']);
});

test('a new submission starts with no first answer', () => {
  const w = setup();
  w.answer(MADE_UP);
  w.again();
  // Back in the lane with newer work while the row still waits.
  w.clock.ms += MIN;
  w.ss.getSheetByName('STAGING_PIPELINE').appendRow([new w.sb.Date(), '3', w.cell('STUDENT_FILE_ID'), CONFIG, TEACHER, 'IN_PROCESS']);
  w.x.buildFlowInputRows();
  assert.equal(w.cell('FIRST_ANSWER'), '', 'it was about the older work');
});

test('the lane has closed the submission: asked again and nothing is held, so the student can submit again', () => {
  const w = setup();
  w.ss.getSheetByName('STAGING_PIPELINE').getRange(2, 6).setValue('ERROR_TIMEOUT');
  w.ss.getSheetByName('ReviewQueue').getRange(2, 6).setValue('ERROR_TIMEOUT'); // 03 told the student and the teacher
  w.answer(MADE_UP);
  assert.equal(w.cell('FIRST_ANSWER'), '');
  w.again();
  write(w, '');
  assert.equal(w.cell('READY_STATUS'), 'ERROR_EMPTY_OUTPUT');
  assert.equal(staging(w), 'ERROR_TIMEOUT');
});

test('the staging tab was renumbered while the AI was asked again: its row is still held', () => {
  const w = setup();
  w.answer(MADE_UP);
  w.again();
  const stg = w.ss.getSheetByName('STAGING_PIPELINE');
  const row = stg.getRange(2, 1, 1, 6).getValues()[0];
  stg.getRange(2, 1, 1, 6).setValues([[new Date(NOW), '9', 'another-file', 'CAS-OTHER', TEACHER, 'COMPLETE']]);
  stg.appendRow(row);
  write(w, '');
  assert.equal(w.cell('READY_STATUS'), 'HELD');
  assert.deepEqual(stg.getRange(2, 6, 2, 1).getValues().map((r) => r[0]), ['COMPLETE', 'HELD']);
});

test('the old row number now names an earlier, finished submission of the same work: that one is left alone', () => {
  const w = setup();
  w.answer(MADE_UP);
  w.again();
  const stg = w.ss.getSheetByName('STAGING_PIPELINE');
  const row = stg.getRange(2, 1, 1, 6).getValues()[0];
  stg.getRange(2, 6).setValue('COMPLETE');
  stg.appendRow(row);
  write(w, '');
  assert.equal(w.cell('READY_STATUS'), 'HELD');
  assert.deepEqual(stg.getRange(2, 6, 2, 1).getValues().map((r) => r[0]), ['COMPLETE', 'HELD']);
});

test('the teacher releases the first answer in their own words, then the second lands: theirs is delivered', () => {
  for (const late of [output(REAL), 'nothing useful', '']) {
    const w = setup();
    w.answer(MADE_UP);
    w.again();
    laneEnds(w);
    w.x.buildFlowInputRows();
    firstIsHeld(w, 'no answer');
    // 39i's change, then the release.
    const fi = w.ss.getSheetByName('FlowInput');
    const theirs = 'Your Campaign Pitch is clear. Come see me about the price.\n\n' + w.sb.resultHalves_(w.cell('GEMINI_FULL_OUTPUT')).lines;
    fi.getRange(2, w.x.FI.GEMINI_FULL_OUTPUT + 1).setValue(theirs);
    w.sb.releaseHeldRows_(fi, [2]);
    write(w, late);
    assert.equal(w.cell('READY_STATUS'), 'HARVESTED', late);
    assert.match(w.doc.getBody().getText(), /Come see me about the price/, late);
    assert.equal(w.cell('FIRST_ANSWER'), '', late);
  }
});

test('released by the teacher: delivered without the note, and not checked again', () => {
  const w = setup();
  w.answer(MADE_UP);
  w.again();
  w.answer(MADE_UP);
  const fi = w.ss.getSheetByName('FlowInput');
  const held = w.sb.heldFeedbackRows_(fi);
  assert.equal(held.length, 1);
  assert.equal(w.sb.releaseHeldRows_(fi, held.map((h) => h.rowNum)).released, 1);
  w.clock.ms += MIN;
  w.x.harvestFlowInputResults();
  assert.equal(w.cell('READY_STATUS'), 'HARVESTED');
  assert.equal(w.delivered(), true);
  assert.equal(w.doc.getBody().getText().includes('QUOTES_NOT_FOUND'), false);
});

test("nothing of the student's work is stored or logged", () => {
  const w = setup();
  w.answer(MADE_UP);
  w.again();
  w.answer(MADE_UP);
  assert.equal(/zebra|lantern|familys/.test(w.everything()), false);
  assert.equal(w.logs.join('\n').includes('sponsor will pay'), false, "nor the AI's quote in the log");
});

test('delivered as before: a quote from the assignment, a doc that can\'t be read, the check off', () => {
  const goal = setup();
  goal.answer('You can now "explain why a lower price brings more buyers to a game".');
  assert.equal(goal.cell('READY_STATUS'), 'HARVESTED');

  const off = setup({ QUOTE_CHECK: 'off' });
  off.answer(MADE_UP);
  assert.equal(off.cell('READY_STATUS'), 'HARVESTED');
  assert.equal(off.delivered(), true);

  const shut = setup();
  shut.sb.responseTextOf_ = () => { throw new Error('no access'); };
  assert.deepEqual([...shut.sb.unfoundQuotes_(output(MADE_UP), '', 'doc', new shut.sb.Date())], []);
  assert.ok(shut.logs.some((l) => /quote check couldn't run/.test(l)));
});

test('the prompt asks for exact words in quotation marks, and the harvest checks only real submissions', () => {
  const src = require('fs').readFileSync(S('15b_StudioFlowPrompts_Flow2_Revised.js'), 'utf8');
  assert.match(src, /quotation marks only around words copied exactly from the student's own work/);
  const w = setup();
  const fi = w.ss.getSheetByName('FlowInput');
  fi.getRange(2, w.x.FI.STAGING_ROW_REF + 1).setValue('FIXTURE');
  w.sb.unfoundQuotes_ = () => { throw new Error('a test row was checked'); };
  w.answer(MADE_UP);
});

// ── Held work never stays shut (39g, 03) ────────────────────────────────────

const column = (w, name, col) => w.ss.getSheetByName(name).getDataRange().getValues().slice(1).map((r) => r[col]);
const where = (w) => ({ fi: column(w, 'FlowInput', w.x.FI.READY_STATUS), lane: column(w, 'STAGING_PIPELINE', 5), queue: column(w, 'ReviewQueue', 5), ledger: w.ledger.getRange(2, w.x.LEDGER.STATUS + 1).getValue() });
const mailed = (w) => { const out = []; w.sb.MailApp.sendEmail = (m) => out.push(m); return out; };
const heldNow = () => { const w = setup(); const mail = mailed(w); w.answer(MADE_UP); w.again(); w.answer(MADE_UP); assert.equal(staging(w), 'HELD'); return Object.assign(w, { mail }); };
// 06 has timed it out and 03 has said so; then its answer comes, and is held.
const heldLate = () => {
  const w = setup(); const mail = mailed(w);
  const fi = w.ss.getSheetByName('FlowInput');
  fi.getRange(2, w.x.FI.REARMS + 1).setValue(2);
  w.ss.getSheetByName('STAGING_PIPELINE').getRange(2, 6).setValue('ERROR_TIMEOUT');
  w.x.backPropagateCompletions();
  assert.equal(mail.length, 1, 'the timeout email');
  w.clock.ms += 15 * MIN;
  write(w, output(MADE_UP));
  assert.deepEqual(where(w), { fi: ['HELD'], lane: ['HELD'], queue: ['ERROR_TIMEOUT'], ledger: 'ERROR_TIMEOUT' });
  return Object.assign(w, { mail });
};
const release = (w, posts) => {
  const real = w.sb._parseFlow2Response_;
  if (!posts) w.sb._parseFlow2Response_ = () => { throw new Error('Service unavailable: Docs'); };
  w.sb.releaseHeldRows_(w.ss.getSheetByName('FlowInput'), []);
  w.clock.ms += MIN;
  w.x.harvestFlowInputResults();
  w.sb._parseFlow2Response_ = real;
  w.x.backPropagateCompletions();
};
// The student's Submit, the bridge, the lane, and the builder, a minute apart.
const submits = (w) => {
  w.ss.getSheetByName('ReviewQueue').appendRow([new w.sb.Date(), STUDENT, w.cell('STUDENT_FILE_ID'), CONFIG, '', 'PENDING']);
  w.x.bridgeQueue();
  const stg = w.ss.getSheetByName('STAGING_PIPELINE');
  w.clock.ms += MIN;
  stg.getRange(stg.getLastRow(), 1).setValue(new w.sb.Date());
  stg.getRange(stg.getLastRow(), 6).setValue('IN_PROCESS');
  w.clock.ms += MIN;
  w.x.buildFlowInputRows();
};
const answers = (w, line) => {
  const fi = w.ss.getSheetByName('FlowInput');
  fi.getRange(fi.getLastRow(), w.x.FI.GEMINI_FULL_OUTPUT + 1).setValue(output(line));
  fi.getRange(fi.getLastRow(), w.x.FI.READY_STATUS + 1).setValue('EVALUATED');
  w.clock.ms += MIN;
  w.x.harvestFlowInputResults();
  w.x.backPropagateCompletions();
};
// What 13 refuses a Submit for: an open queue row for the file.
const open = (w) => where(w).queue.some((s) => s === 'PENDING' || s === 'STAGED');

test('released feedback that can\'t be posted closes the submission: the teacher is told, and the student can submit again', () => {
  const w = heldNow();
  release(w, false);
  assert.deepEqual(where(w), { fi: ['ERROR_HARVEST_FAILED'], lane: ['ERROR_EVALUATION'], queue: ['ERROR_EVALUATION'], ledger: 'ERROR_EVALUATION' });
  assert.equal(w.mail.length, 1);
  assert.match(w.mail[0].subject, /Feedback couldn't be made/);
  assert.match(w.mail[0].body, /couldn't be put in the student's work, so no feedback was sent/);
  submits(w);
  answers(w, REAL);
  assert.deepEqual(where(w), { fi: ['ERROR_HARVEST_FAILED', 'HARVESTED'], lane: ['ERROR_EVALUATION', 'COMPLETE'], queue: ['ERROR_EVALUATION', 'COMPLETE'], ledger: 'COMPLETE' });
  assert.equal(w.mail.length, 1);
});

test('the same after its check had timed out: told once more, unless the teacher has changed the row since', () => {
  const w = heldLate();
  release(w, false);
  assert.deepEqual(where(w), { fi: ['ERROR_HARVEST_FAILED'], lane: ['ERROR_EVALUATION'], queue: ['ERROR_EVALUATION'], ledger: 'ERROR_EVALUATION' });
  assert.equal(w.mail.length, 2);
  w.x.backPropagateCompletions();
  assert.equal(w.mail.length, 2, 'once');
  for (const status of ['COMPLIANT', 'COMPLETE', 'ARCHIVED']) {
    const done = heldLate();
    done.ledger.getRange(2, done.x.LEDGER.STATUS + 1).setValue(status);
    release(done, false);
    assert.equal(where(done).ledger, status);
    assert.deepEqual(where(done).queue, ['ERROR_EVALUATION'], 'and it isn\'t looked at every minute');
    assert.equal(done.mail.length, 1);
  }
});

test('a release that can\'t be posted never closes newer work already in the lane', () => {
  const w = heldLate();
  w.ss.getSheetByName('STAGING_PIPELINE').appendRow([new w.sb.Date(w.clock.ms + 1), '3', w.cell('STUDENT_FILE_ID'), CONFIG, TEACHER, 'IN_PROCESS']);
  w.ss.getSheetByName('ReviewQueue').appendRow([new w.sb.Date(), STUDENT, w.cell('STUDENT_FILE_ID'), CONFIG, '', 'STAGED']);
  release(w, false);
  assert.deepEqual(where(w).lane, ['ERROR_EVALUATION', 'IN_PROCESS']);
  assert.deepEqual(where(w).queue, ['ERROR_TIMEOUT', 'STAGED']);
  assert.equal(w.mail.length, 1, 'the newer check is what counts now');
});

test('work submitted again while feedback is held is checked, and the held result never blocks another Submit', () => {
  for (const [how, make] of [['held late', heldLate], ['held, sent from the doc or after the pipeline was cleared', heldNow]]) {
    const w = make();
    submits(w);
    assert.deepEqual(where(w).fi, ['SUPERSEDED', 'READY'], how);
    assert.deepEqual(where(w).lane, ['SUPERSEDED', 'IN_PROCESS'], how);
    assert.deepEqual([...w.sb.heldFeedbackRows_(w.ss.getSheetByName('FlowInput'))], [], how);
    answers(w, REAL);
    assert.deepEqual(where(w).fi, ['SUPERSEDED', 'HARVESTED'], how);
    assert.equal(where(w).ledger, 'COMPLETE', how);
    assert.equal(open(w), false, how);
    assert.equal(w.doc.getBody().getText().includes('every single seat'), false, 'the older result is never posted');
    // And a third time.
    submits(w);
    assert.deepEqual(where(w).fi, ['SUPERSEDED', 'HARVESTED', 'READY'], how);
  }
});

test('the newer work is held too: only the older one is set aside, and the newer one can be released', () => {
  const w = heldLate();
  submits(w);
  const fi = w.ss.getSheetByName('FlowInput');
  fi.getRange(3, w.x.FI.REARMS + 1).setValue(2);
  answers(w, MADE_UP);
  w.clock.ms += MIN;
  w.x.buildFlowInputRows();
  assert.deepEqual([where(w).fi, where(w).lane], [['SUPERSEDED', 'HELD'], ['SUPERSEDED', 'HELD']]);
  release(w, true);
  assert.deepEqual([where(w).fi, where(w).lane, where(w).queue], [['SUPERSEDED', 'HARVESTED'], ['SUPERSEDED', 'COMPLETE'], ['ERROR_TIMEOUT', 'COMPLETE']]);
});

test('held feedback still waits: the builder never asks again for the submission it was made for', () => {
  const w = heldNow();
  w.clock.ms += 3 * 24 * 60 * MIN;
  w.x.buildFlowInputRows();
  w.ss.getSheetByName('STAGING_PIPELINE').getRange(2, 6).setValue('IN_PROCESS'); // the lane's row was never marked
  w.x.buildFlowInputRows();
  w.x.backPropagateCompletions();
  assert.deepEqual(where(w).fi, ['HELD']);
  assert.equal(w.mail.length, 0);
  // Released before the newer work is built: it is posted, then the newer work is checked.
  const both = heldLate();
  both.sb.releaseHeldRows_(both.ss.getSheetByName('FlowInput'), []);
  submits(both);
  assert.deepEqual(where(both).fi, ['RELEASED']);
  both.x.harvestFlowInputResults();
  both.x.buildFlowInputRows();
  assert.deepEqual(where(both).fi, ['HARVESTED', 'READY']);
  assert.equal(both.delivered(), true);
});

test('work already stuck behind a hold is let go: closed when nothing is left to post, set aside when newer work finished', () => {
  const stuck = heldNow();
  stuck.ss.getSheetByName('FlowInput').getRange(2, stuck.x.FI.READY_STATUS + 1).setValue('ERROR_HARVEST_FAILED');
  stuck.x.buildFlowInputRows();
  stuck.x.backPropagateCompletions();
  assert.deepEqual([where(stuck).lane, where(stuck).queue, stuck.mail.length], [['ERROR_EVALUATION'], ['ERROR_EVALUATION'], 1]);

  const passed = heldNow();
  const fi = passed.ss.getSheetByName('FlowInput');
  const row = fi.getRange(2, 1, 1, fi.getLastColumn()).getValues()[0];
  fi.getRange(2, passed.x.FI.READY_STATUS + 1).setValue('ERROR_HARVEST_FAILED');
  row[passed.x.FI.READY_STATUS] = 'HARVESTED';
  fi.appendRow(row);
  passed.ss.getSheetByName('STAGING_PIPELINE').appendRow([new passed.sb.Date(), '3', passed.cell('STUDENT_FILE_ID'), CONFIG, TEACHER, 'COMPLETE']);
  passed.ss.getSheetByName('ReviewQueue').appendRow([new passed.sb.Date(), STUDENT, passed.cell('STUDENT_FILE_ID'), CONFIG, '', 'COMPLETE']);
  passed.x.buildFlowInputRows();
  passed.x.backPropagateCompletions();
  assert.deepEqual([where(passed).lane, where(passed).queue, passed.mail.length], [['SUPERSEDED', 'COMPLETE'], ['SUPERSEDED', 'COMPLETE'], 0]);
});

const lanes = (w, rows) => rows.forEach(([minAgo, status, queueRef]) => w.ss.getSheetByName('STAGING_PIPELINE')
  .appendRow([new Date(w.clock.ms - minAgo * MIN), String(queueRef), w.cell('STUDENT_FILE_ID'), CONFIG, TEACHER, status]));
const queued = (w, status) => w.ss.getSheetByName('ReviewQueue').appendRow([new w.sb.Date(), STUDENT, w.cell('STUDENT_FILE_ID'), CONFIG, '', status]);

test('feedback that was posted, its row left held (another was marked): finished, never told as a failure', () => {
  const w = heldNow();
  release(w, true);
  assert.equal(w.delivered(), true);
  w.ss.getSheetByName('STAGING_PIPELINE').getRange(2, 6).setValue('HELD');
  w.ss.getSheetByName('ReviewQueue').getRange(2, 6).setValue('STAGED');
  w.x.buildFlowInputRows();
  w.x.backPropagateCompletions();
  assert.deepEqual(where(w), { fi: ['HARVESTED'], lane: ['COMPLETE'], queue: ['COMPLETE'], ledger: 'COMPLETE' });
  assert.equal(w.mail.length, 0);
  // Posted for an earlier submission is not posted for this one.
  lanes(w, [[-1, 'HELD', 3]]);
  queued(w, 'STAGED');
  w.x.buildFlowInputRows();
  w.x.backPropagateCompletions();
  assert.deepEqual([where(w).lane, where(w).queue, w.mail.length], [['COMPLETE', 'ERROR_EVALUATION'], ['COMPLETE', 'ERROR_EVALUATION'], 1]);
});

test('an older check that answers after newer work was sent is left out, and the newer result still reaches the student', () => {
  const late = (w, line) => {
    const fi = w.ss.getSheetByName('FlowInput');
    fi.getRange(2, w.x.FI.GEMINI_FULL_OUTPUT + 1).setValue(output(line));
    fi.getRange(2, w.x.FI.READY_STATUS + 1).setValue('EVALUATED');
    w.clock.ms += MIN;
    w.x.harvestFlowInputResults();
  };
  const w = heldLate();
  submits(w);
  late(w, REAL);
  assert.deepEqual([where(w).fi, where(w).lane, w.delivered()], [['SUPERSEDED', 'READY'], ['SUPERSEDED', 'IN_PROCESS'], false]);
  w.ss.getSheetByName('FlowInput').getRange(3, w.x.FI.REARMS + 1).setValue(2);
  answers(w, MADE_UP);
  late(w, REAL);
  assert.deepEqual(where(w).fi, ['SUPERSEDED', 'HELD']);
  release(w, true);
  assert.deepEqual([where(w).fi, where(w).ledger], [['SUPERSEDED', 'HARVESTED'], 'COMPLETE']);
  assert.match(w.doc.getBody().getText(), /every single seat/, 'what the teacher released');
  // The newer work's check failed: the older answer is all the student has.
  const failed = heldLate();
  submits(failed);
  failed.ss.getSheetByName('FlowInput').getRange(3, failed.x.FI.READY_STATUS + 1).setValue('ERROR_NO_ANSWER');
  late(failed, REAL);
  assert.equal(failed.delivered(), true);
});

test('a release that crosses with a new submission is never posted over it', () => {
  const w = heldLate();
  submits(w);
  w.ss.getSheetByName('FlowInput').getRange(2, w.x.FI.READY_STATUS + 1).setValue('RELEASED');
  w.x.harvestFlowInputResults();
  assert.deepEqual([where(w).fi, where(w).lane, w.delivered()], [['SUPERSEDED', 'READY'], ['SUPERSEDED', 'IN_PROCESS'], false]);
});

test('a posted result finishes the newest submission it answers, and never a newer one waiting in line', () => {
  // [staging rows before, after]: minutes ago, status, queue row.
  for (const [what, before, after, ref] of [
    ['held, behind one that timed out', [[30, 'ERROR_TIMEOUT', 2], [12, 'HELD', 3]], ['ERROR_TIMEOUT', 'COMPLETE']],
    ['tried again, and waiting for a lane', [[30, 'ERROR_TIMEOUT', 2], [12, 'PENDING_INFERENCE', 3]], ['ERROR_TIMEOUT', 'COMPLETE']],
    ['submitted again since', [[12, 'ERROR_TIMEOUT', 2], [2, 'PENDING_INFERENCE', 3]], ['COMPLETE', 'PENDING_INFERENCE']],
    ['tried again in the minute its answer came', [[40, 'ERROR_EVALUATION', 2], [30, 'COMPLETE', 3], [0, 'IN_PROCESS', 4]], ['ERROR_EVALUATION', 'COMPLETE', 'COMPLETE'], 4],
    ['closed as unusable, then answered', [[30, 'ERROR_TIMEOUT', 2], [12, 'ERROR_EVALUATION', 3]], ['ERROR_TIMEOUT', 'COMPLETE']],
  ]) {
    const w = setup();
    w.sb.STAGING = w.ss.getSheetByName('STAGING_PIPELINE');
    w.sb.STAGING.deleteRows(2, 1);
    lanes(w, before);
    const row = w.ss.getSheetByName('FlowInput').getDataRange().getValues()[1];
    row[w.x.FI.TIMESTAMP] = new Date(w.clock.ms - 10 * MIN); row[w.x.FI.ARMED_AT] = new Date(w.clock.ms - MIN); row[w.x.FI.STAGING_ROW_REF] = ref || 2;
    w.sb._fiMarkStagingComplete_(w.sb.STAGING, row);
    assert.deepEqual(where(w).lane, after, what);
  }
});

test('newer work that was never checked leaves the held result for the teacher', () => {
  const w = heldLate();
  w.ss.getSheetByName('STAGING_PIPELINE').appendRow([new w.sb.Date(), '3', w.cell('STUDENT_FILE_ID'), CONFIG, TEACHER, 'ERROR_TIMEOUT']);
  w.ss.getSheetByName('ReviewQueue').appendRow([new w.sb.Date(), STUDENT, w.cell('STUDENT_FILE_ID'), CONFIG, '', 'ERROR_TIMEOUT']);
  w.clock.ms += MIN;
  w.x.buildFlowInputRows();
  assert.deepEqual([where(w).fi, where(w).lane], [['HELD'], ['HELD', 'ERROR_TIMEOUT']]);
  release(w, true);
  assert.deepEqual([where(w).fi, where(w).lane, w.delivered()], [['HARVESTED'], ['COMPLETE', 'ERROR_TIMEOUT'], true]);
});

test('released, with its old row number now on earlier, finished work: its own row is the one finished', () => {
  const w = heldNow();
  const stg = w.ss.getSheetByName('STAGING_PIPELINE');
  const row = stg.getRange(2, 1, 1, 6).getValues()[0];
  stg.getRange(2, 6).setValue('COMPLETE');
  stg.getRange(2, 1).setValue(new Date(NOW - 99 * MIN));
  stg.appendRow(row);
  release(w, true);
  assert.deepEqual([where(w).fi, where(w).lane, where(w).queue], [['HARVESTED'], ['COMPLETE', 'COMPLETE'], ['COMPLETE']]);
});

test('released and already posted by a run that stopped part way: finished, not posted twice', () => {
  const w = heldNow();
  release(w, true);
  w.ss.getSheetByName('FlowInput').getRange(2, w.x.FI.READY_STATUS + 1).setValue('RELEASED');
  w.ss.getSheetByName('STAGING_PIPELINE').getRange(2, 6).setValue('HELD');
  w.ss.getSheetByName('ReviewQueue').getRange(2, 6).setValue('STAGED');
  w.clock.ms += MIN;
  w.x.harvestFlowInputResults();
  w.x.backPropagateCompletions();
  assert.deepEqual([where(w).fi, where(w).lane, where(w).queue], [['HARVESTED'], ['COMPLETE'], ['COMPLETE']]);
  assert.equal(w.doc.getBody().getText().split('Marketing Director is clear').length, 2, 'posted once');
});
