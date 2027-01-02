---
title: Run a customer simulation and read its results
route: /dashboard/simulation
keywords: [customer simulation, early access, ask for access, request access, buy a pack, simulation pack, suggestions, what to do, summary, see all, not named in answers, next questions, fan-outs, complete your page, simulation, invented customers, personas, edit personas, one customer, customer path, who customers pick, simulation results, what if, shortlist, more questions, buy more questions, monthly limit, not open, closed, free trial, free prompts, used up, paid plan, prompts left, allowance, own ai key, api key, reading model, spending limit, try 1 prompt, download, export, excel, pdf, saved tries, your pages, own page, not on the page, simulated prompts, run again, chat, mcp, claude, chatgpt app, history, topics, country, countries, several countries, main country, currency, currencies, budget, price, weakest prompts, basis, guess, source, add my questions, customer questions, google demand, waiting for answers]
synonyms: [simulate customers, test my answers with customers, synthetic customers, would customers choose us]
plan: all
updated: 2027-01-02
last_checked: 2027-01-02
owner: Cihan
app_version: 0.5.0
approved: false
sources: [web/messages/en.json]
---
**Customer Simulation** lets your customer personas read the real AI answers to the prompts you track, and shows whom they pick. None of them is a real person. It is a simulation, not a sales forecast. Open it from **Simulation** in the left menu, right under **Action Center**. It has three tabs: **Set-up**, **Results** and **Journey map**. Admins and managers start it under **Set-up** › **New simulation**, in four steps that open ready to start. Everyone who can see the brand reads the other two.

## Which prompts should we try?
Pick where the prompts come from:

- **By topic** brings a topic's prompts. Those where a competitor is named and you aren't come first.
- **All my prompts** shows all your tracked prompts. Search them, or narrow them by where you stand, topic, stage, basis, demand, country or tag.
- **What you miss** lists the prompts where a competitor is named and you aren't.
- **Picked for you** lists up to 10: those with a basis first, then the ones closest to a purchase.
- **Start from a page** finds prompts for one page of your site. It has its own article.

You can pick up to 50 prompts. A prompt that says **Waiting for answers** has nothing to read, so it can't be ticked. While none of them has answers, the page says so, and you can start once the first ones are in.

## Has a basis or a guess?
No AI platform shares how often a question is asked. So each prompt shows where it came from and how much it is searched on Google.

**Has a basis** (a filled dot) means something shows that people ask it:

- it comes from Search Console, Google Analytics, your own keywords or Google's "People also ask";
- you typed or imported it yourself;
- or its Google demand is **High**, with at least 100 searches a month.

**Guess** (an empty dot) is every other prompt, such as a suggestion nobody seems to search for. It can still give you ideas. **Google demand not measured yet** means its keywords haven't been looked at, and **Source not recorded** means we don't know where it came from.

Prompts with a basis come first in every list. Under **All my prompts** you can show one kind only.

## Adding the questions your customers ask
Press **Add my questions** on the first step and write one question on each line. Good places to look are the search box on your site, your support and sales messages, and the Google searches that bring people to you. Don't write personal data, such as a customer's name.

Before you save, you see how many are new and how many your plan has room for. The others are saved and wait for a free spot in **Tracked Prompts**. **Track now** asks the AI engines right away; **Just add** leaves it to the next daily run.

The new questions stay at the top as **Waiting for answers**. You can pick them once their answers are in; open the page again to see them.

## Prompts tracked in several countries
AI answers differ by country, so a prompt tracked in two countries is simulated in each one on its own. The list shows such a prompt with a line for each country. Only one is ticked for you: your brand's main country, or the first one if the prompt isn't tracked there. Tick the others if you want them. Each country counts as one prompt of the month, and the total shows before you start.

Results never mix two countries. If a run has several, switch between them with the buttons on top of **Summary** and **Suggestions**; the report has a part for each. **Run again** and **Compare with the one before** stay in the same country. A country without recent answers gives no result and isn't counted; the results say which.

The country's name shows only where a prompt or a list has more than one.

## Have we tried this prompt before?
Each prompt says **Done**, with the date, or **Not done**. Use the buttons above the list to see only one kind. A simulation that stopped halfway doesn't count as done.

The ready lists tick only prompts not done yet, so you don't try the same one twice by accident. You can still tick a done one by hand, for example after you changed a page. The line above the list then says how many were simulated before. **Select all** takes the ones not done first.

## Whose answers should be read?
Only the AI platforms you track are listed. The simulation reads their answers from the last 7 days. A platform with **No answers yet** to the prompts you picked can't be chosen.

## Which personas should read the answers?
A persona is a kind of customer you have. An agent is one customer made from it: the same persona becomes many agents, each with a slightly different budget and patience.

The first time, your personas are made from the prompts you picked when you press **Start**. After that, this step lists them. Search them, and leave out those who shouldn't read. At least one has to stay for each topic you picked. **Create new persona** opens the form for one more, and your picks stay. A persona you add later reads unless you leave it out.

## Check and start
The last step shows what you picked, with **Change** beside each line. 100 agents read the answers. 1,000 isn't open yet: it would add detail about small groups, while the overall result stays about the same. Nothing runs until you press **Start**.

## Reading with your own AI key
On the Enterprise plan, **Set-up** › **Reading model** lets an admin choose who reads: Ansvisor's model, or a model of yours on your own AI key. Pick a provider and model, paste the key, and set a monthly limit. It is the same key as in **Settings** › **AI Providers**; which key Chat uses doesn't change.

- **Try 1 prompt** comes first with a new model. Then you see what it used and what the rest may cost. An answer already read costs nothing again. Your provider's bill has the exact amount.
- Your own key uses the same number of prompts of your plan.
- At the spending limit, or if the key stops working, the simulation stops and admins are told. It uses none of your prompts, and we never switch to Ansvisor's model.
- Results of different models, or a try and its rest, are not compared.

Only admins see the amounts.

## How many prompts can we simulate?
Your plan has a number of prompts to simulate each month, shared by all your brands. The set-up and the journey map show how many are used and how many are left before you start.

One prompt simulated once counts as one, on however many AI platforms. In two countries it counts as two. Running it again counts again. A prompt that gives no result isn't counted, so a simulation that stops halfway uses none. The number is apart from your AI usage.

During a free trial the number is for the whole trial, not each month: you can simulate 10. Some accounts get a few to try it, once.

You can't start more than is left. Pick fewer, wait for the day the count starts again, or ask for more. The ready lists tick no more than you have left.

## My plan ended. Where are my results?
They stay. **Results** and **Journey map** open as before, and you can still download them. **Set-up** says that a simulation needs an active plan: press **Choose a plan** to start new ones. The same goes for the AI agents.

## The plan we agreed with your company
If we agreed a plan for your company, its card in **Settings › Billing** says how many prompts you can simulate a month, before you pay. The number opens once the payment is confirmed. Prompts you simulated earlier in the same month count as used. Without that line, the plan doesn't include Customer Simulation: write to us to add it. If the plan ends, its number ends with it.

## You've used your free prompts
Some accounts can try Customer Simulation with a few prompts: 5, or as many as **What I have left** says in an account we prepared for you. They are given once, not each month, and an own AI key doesn't add to them. The page shows how many are used. A prompt without a result isn't counted.

Once they are used, no new simulation starts and the set-up can't be changed, here, in Chat or over MCP. To go on, you need to move to a paid plan: press **Contact us**, write how many prompts you'd like to simulate and press **Send**. We write back to the e-mail address you sign in with. If we already offered your account a plan, the button is **See your plan** and opens Billing. Your results stay: you can still read and download them, and try changes in **What if**.

## Asking for early access
Customer Simulation is in early access: we're opening it to a few teams first. Until it is open on your account, **Simulation** in the left menu says **Early access**, and every screen is filled with an example: Nike, with sample numbers. Look through **Set-up**, **Results** and **Journey map** to see what you get.

To use it for your own brand, press **Ask for access**. Any button that starts, saves or downloads something asks for it too. Admins and managers can ask; others see a note to ask one of them. Once we open it, we e-mail the address you sign in with. You start with 10 prompts to simulate, and the page shows how many are left.

## The page says it isn't open on your account
On some accounts Customer Simulation is closed. The page then says what it does and has one button. Admins and managers press **Contact us**, write how many prompts they'd like to simulate and press **Send**. We write back to the e-mail address they sign in with.

We may open it for some days only. Then the line about your prompts also says until when, and the number is for all of those days. When they end, the page closes by itself and says so; a simulation that is still running finishes. Your results are kept. To keep using it, you need to move to a paid plan: write to us, and you see them again once it is open. The rest of Ansvisor stays as it is.

## Buying a simulation pack
On Growth and the agency plans, admins see **Buy a pack** beside the number of prompts left, in the set-up, on the journey map and when you start from a page.

1. Press **Buy a pack**. Billing opens with the pack that covers what you are missing.
2. Press **Review and pay**, then **Pay**.
3. Press **Back to the simulation**. You return to the same step, with what you had picked.

Your plan's monthly number is used first, then your packs. Before you start, the page says how many come from your packs. If a simulation gives no result, that prompt goes back to where it came from. Packs are valid for 12 months and don't renew. On Starter, the button is **Move to Growth**.

## Do you need more prompts?
Below the steps, press **Contact us**. Write how many prompts you need, choose **A month** or **A year**, add a note if you like, and press **Send**. Our team writes back to the e-mail address you sign in with. Sending a request buys nothing and changes nothing in your plan. Admins and managers can send up to 5 requests a day for the workspace.

## Changing your personas
Open **Set-up** › **Personas**. Admins and managers can change each one: its name, what it looks for, how many of 100 agents are like it, how much each thing matters, what it won't do without, and how it decides. Press **Create new persona** for another kind, up to 10 in a group. A topic can have personas of its own; the others use the **General** ones.

What matters to them is a fixed list, worked out from your prompts. Changes count from the next simulation, and results you already have stay as they are. **Make again** deletes a group: new personas are made the next time a simulation needs them. Don't enter real people.

## Prices and currencies
Where price matters to your customers, each country counts in its own currency: Türkiye in TRY, Germany in EUR. We never convert an amount.

You can give a persona the most it would pay. Open **Set-up** › **Personas**, press **Edit** and write the amount. If your prompts are tracked in countries with other currencies, press **Add** beside the currency and give an amount for it too. An amount counts only in countries with that currency. Where you leave it empty, we work one out from the prices in that prompt's own answers in that country. If fewer than three brands have a price there, that persona has no budget for the prompt.

Some answers give a price in another currency, or with a sign that doesn't say which one, like $ in Canada. We don't guess: that price counts as not known. The prompt's page and the report say so.

## While it runs
The page shows how many answers have been read, and you can leave it: the simulation goes on without you.

**You're in the queue** means many simulations are running at once. The brands take turns, so yours goes on by itself when its turn comes. We don't show a time, as nobody knows it. If its turn doesn't come for an hour, it stops and none of your prompts are used.

If it stops halfway, the page says why, and none of your prompts are used. Start it again and it goes on from where it was.

## Reading the results
**Results** opens on the **Summary** of the latest finished simulation, one stage at a time. **Choose (BOFU)** counts who chose you, **Compare (MOFU)** who put you on their shortlist, and **Learn (TOFU)** who remember you. In the last two an agent can keep several brands.

- The first card says whom the agents ended up with. It counts decisions: each agent decides once for every prompt on every AI platform.
- The second says how many of 100 agents came out with you.
- **Which result comes first?** shows the average of prompts with a basis and of guesses apart. It appears when the stage has both.
- **Learn why** has the most common reasons why not.
- **Do these first** has up to three things to do.

**Not tested yet** means the results have not been compared with real visits.

## Prompts, topics, personas and pages
Choose what the second card shows with the first list on it:

- **Prompts**: each on its own. **Detailed** adds your page and the main reason on each platform.
- **Topics**: a topic's average. **Open** shows its prompts and why agents didn't choose you.
- **Personas**: which kind of customer picks you, and what stopped the others.
- **Your pages**: what the answers did with your site.

The second list sorts them. A long list is cut short: press **See all** for the whole of it, with a search.

## What should we do now?
**Results** › **Suggestions** lists all there is to do in a country:

- **Complete your page**: your pages, in the order of their likely effect. **Add** means we read the page and it doesn't say this. **Clarify** means it does, but the answers don't pick it up. **Check** means we don't know, so look yourself. Add only what is true.
- **Write one article**: topics no page of yours fits.
- **Be on the sites AI reads**: sites the answers used as a source in the last 30 days, for prompts that leave you out.

Press **Open** for the result, or for the way into the answers. Articles and sites come from the 20 prompts that miss you on the most AI platforms; the page says how many more there are.

An effect counts only if the answers pick it up and the AI recommends you. It is not a promise.

## Comparing with the simulation before
Press **Compare with the one before** to see what rose and fell. Each prompt is compared with its own last result in the same country on the same AI platform, even if that was several simulations ago; you see the dates. Its personas must be the same; the lines on top say how many were left out. If we worked out a persona's budget and you read other AI platforms this time, that prompt is left out too, and you see which platforms. A change counts from 5 points, and only when the two likely ranges are apart. A smaller difference is **Unclear**; no difference at all is **Unchanged**.

The button appears after your second simulation.

## The prompts you simulated
**Results** › **Simulated** lists every prompt you ran, once each: its latest result, when it was last run and how many times. Search it, or pick a topic. Press a row to see each AI platform, your page, the main reason and all the dates. The up and down arrow keys move between rows.

**Run again** opens the last step of the set-up with that prompt. Nothing runs until you press **Start**. Tick several to run them together. A prompt you no longer track stays in the list, but can't be run again. Admins and managers can run prompts again.

**Download** saves what the search and the topic find, as a list (PDF) or a table (Excel).

## Your pages in the answers
**Your pages** has a part for each prompt. Pick an AI platform to see:

- which of your pages it cited, and in how many answers;
- how the answers describe you;
- what they say in your favour, where they say you fall short, and what they leave out about you.

When a simulation runs, AI also reads these pages on your own site. **What your page says about these** then marks what the answers leave out or fault as **On the page**, with the page's own words, **Not on the page**, **The page says no** or **Not sure**. **Not on the page** means we read all of it. Check **Not sure** yourself.

The last line shows how many agents would end up with you if the answers said all of it and the AI recommended you. It leaves out your price, and it is not a promise.

## Why agents didn't choose you
Press a number to open it. You see whom the agents chose, the likely range, your page, and one main reason for each agent who didn't choose you, such as a need the answer doesn't mention about you, or a price above what that agent would pay. **Other reasons** adds up the rarest ones. **What do the answers say of each brand?** puts you and your competitors side by side: how each is described, its place in the answer, its price, and each need as **Yes**, **No** or **Not said**. The card at the top moves to another prompt or AI platform.

## One agent's path
In an opened result, **Agents one by one** shows every agent as a number, under what they did. Press a number to follow that agent: which brands the answer named, how it compared them on what matters to it, what it decided and what it does next. **See the whole answer** opens the real AI answer it read. **Previous** and **Next** move to another agent.

The agent is invented, and how much it reads is an assumption. A result of an older version of the simulation doesn't have this card.

## When the answers don't name you
Press **See how** in an opened result, or **Open** beside an article or a site under **Suggestions**. You see:

- what people ask next, where each question comes from, and whether you're in those answers. A question you don't track shows **Track**: we haven't looked at its answers yet;
- what AI searched for, and whether the words are on your pages. **Mentioned on this page** says the words are there, not that the page answers it. **Not on the pages checked** speaks only of pages Site Audit has checked: (i) says how many.

Both come from ChatGPT; other platforms don't share theirs. Where Google's "People also ask" is read for a prompt, its questions are listed too.

## Choosing your next step
Under it are three steps: complete a page you have, write one article for the whole topic, or be on the forums, blogs and publications AI cites. **Suggested** marks the one your data points to. With too little data, none is marked. If the simulation read your page, you see what customers look for and it doesn't say; otherwise, AI's searches we didn't find on it.

**Prepare the draft** and **Prepare the article** open the Editor, and use its AI allowance if you let AI write. Nothing is published until you approve it. **Open the list** shows the outreach list; you write to the sites yourself. **Download** saves it all as a table (Excel).

Opening this screen uses no AI. Closing the gaps is not a promise that you'll be in the answers.

## Seeing the whole journey
The **Journey map** tab shows a tracked prompt and what people ask after it, in three steps: Learn, Compare and Choose. Pick the prompt on top; one map is of one country.

- **Strong** means you're in half of the last 7 days' answers or more, **Few** in fewer. **Not tracked** means we haven't looked.
- The step in red is where a competitor is named most ahead of you. With too few answers, none is red.
- Press a question for its numbers and the way into its answers.

Tick questions to simulate them. You see how many prompts it uses, and nothing starts before you press **Start**. A question you don't track has to be tracked first and get its answers.

**Would they choose you?** averages your simulated questions in each step. It says nothing about moving from one step to the next. **Download** saves the map as a table (Excel).

## What if the answers said something else?
Open **Results** › **What if?** and pick any prompt you simulated and an AI platform, or press **Try** in an opened result. It lists what the AI answers could say of you and don't yet: that they name you, recommend you, name you first, or say you have what customers look for. Tick one or more, or type the price the answers would give. The same agents decide again, and you see how many would choose you **Now** and **With your ticks**. Of the 100 figures, green ones chose you already and your ticks win the gold ones.

The number beside each line is how many agents it adds together with what is already ticked. **The difference is clear** appears only when the two likely ranges are apart. Tick only what is true of your brand. This shows what would change if the answers said it, not that they will.

## Moving between prompts and saving the result
The prompt list on **What if?** has every simulated prompt by topic, not only those of the last run. Type to search it. Your ticks and the AI platform stay when you change the prompt; a typed price doesn't.

On top is **The two changes that win the most together**, with **Try** to tick them. Under the result is your page in those answers.

**Download** saves the prompt's result on all its AI platforms, as a report (PDF) or a table (Excel): your ticks together, then each change alone. **Already there** means that platform's answers say it already.

## Saving a try
Press **Save this try** to keep one. **Saved tries** lists what you changed and the result, with **Show** to tick the same again and **Remove**. Admins and managers can save up to 20 tries for one result.

## Asking in Chat or your AI app
Ask **Chat**, or an AI app you connected with MCP, about your simulations: the results, the prompts you simulated, the way into answers that don't name you, and the journey map. Reading uses none of your prompts.

You can also ask it to simulate prompts:

- **Chat** shows a card with the prompts, their countries, how many it uses and how many are left. Nothing starts until you approve it.
- **Your AI app** first gets the same numbers and a code for exactly that list, and starts nothing. It should show you the numbers and ask you. A changed list needs a new code. Your app may be set to go on without asking, so check its settings.

Admins and managers can start one. From an AI app this needs the Growth plan or higher.

## Downloading everything
On **Results** › **Summary**, press **Download all**:

- **Short report (PDF)** is made to share: what was simulated, then for each stage how many decisions went to you and each competitor, the most common reasons and your prompts with the weakest first. Your saved tries follow.
- **Detailed report (PDF)** has topics and personas instead of the weakest prompts, then every prompt by stage with your page, and how it was all worked out.
- **All the numbers (Excel)** has a sheet each for results, brands, reasons, agents, what each agent did, and saved tries. Each prompt has its topic, country, tag, demand, source, basis and what your page says.

The PDFs can't show Arabic, Chinese, Japanese or Korean letters yet.

All cover the latest finished simulation, every stage and every AI platform, and say that it isn't a sales forecast. To take one card alone, use the picture button on it.
