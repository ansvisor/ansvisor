---
title: See whether AI agents would choose you
route: /dashboard/simulation
keywords: [ai agents, basis, guess, source, google demand, add my questions, ai agent, agent simulation, task, tasks, buy for me, shopping agent, book an appointment, ask for an offer, agent chooses, test agent, own agent, create agent, conditions, budget, question, source, results, chosen, tries, not found, suggestions, what if, download, excel, journey map, steps, chat, mcp, page, target page, google analytics, revenue, sales, key events]
synonyms: [would an ai agent pick us, agents that shop, agentic shopping, autonomous agents, agent mode]
plan: all
updated: 2027-01-01
last_checked: 2027-01-01
owner: Cihan
app_version: 0.5.0
approved: false
sources: [web/messages/en.json]
---
More and more people give an AI agent a task, such as "find this and order it". **Customer Simulation** can try that for you. Open **Simulation** in the left menu and, under the page's title, switch from **People** to **AI agents**. You pick tasks, test agents search the web and read the pages they find, and choose by fixed rules. Admins and managers set it up in four steps, and nothing runs until you press **Start**. It is a simulation, not a sales forecast.

## What should the agent do?
**From my prompts** lists the prompts you track. Search them, or narrow them by topic, stage, basis, and done or not done. Pick up to 25, or as many as you have left this month.

**I'll write it** is for one task in your own words, the way a customer would tell their agent.

When you press **Next**, your prompts are turned into tasks. Read them and change the words if you like. If that doesn't work for a prompt, it is used as it is. Each prompt is worded once.

## Which prompts come first?
Those that people really ask. Under each prompt you see where it came from and how much it is searched on Google. **Has a basis** means something shows people ask it: it comes from Search Console, for example, or you typed it yourself. **Guess** means nothing shows that yet. The full rule is in the article about **People**.

With **Add my questions** you can write what your customers ask, one question on each line. Don't write personal data. The questions join the prompts you track, within your plan's limit. Agents don't need AI answers first, so the new ones are picked at once, as many as you have room for.

In the results, **All tasks** shows the same under each task. A task you wrote yourself has no such line.

## How far does an agent go?
Under **Check the tasks**, choose one: **Find options**, **Choose where to buy**, **Choose where to book** or **Choose whom to ask for an offer**. The agent only chooses: it never orders, books or sends a form. A task you wrote yourself can also be **Just find out**.

Conditions are optional: the most to spend, the most days and the place. They count for every task that isn't a question. The budget is in the currency of the country you picked. If we don't know that currency, no budget is asked for.

The agents always stop before the last step. They buy nothing, send no form and open no account.

## Questions that only ask to learn
Some prompts only ask for information, like how to clean something. Nobody buys there, so the agent chooses no company. It researches, writes an answer and uses sites it read as the source. What counts is whose page becomes that source. Such a task is marked **Question** and has no conditions.

## Which agents try?
For a task, pick from eight ready agents, such as **Looks for the cheapest**, **Looks for trust** or **Takes the first that fits**. For a question there are four, such as **Wants a short answer**. At least one has to stay on.

Each task is tried 100 times, shared out between the agents you picked. Companies come in a different order in every try, so the result doesn't hang on one order.

**Create new agent** makes one of your own: its name, what it looks at (up to 3, the first matters most), how it decides, and anything else it wants. A brand can keep up to 10. **Delete** removes one; results you already have stay.

## How many prompts does it use?
One task counts as one prompt of the same monthly number that **People** uses. The last step says how many it will use before you start. When the month's number runs out, packs cover the rest. A task without a result isn't counted, and a simulation that stops halfway uses none.

If too many tasks give no result in a day, no new one starts until the next day. The same goes for 30 days: once as many gave none as your monthly number, and at least 10, the page says on which day you can start again.

## Are these ChatGPT or Gemini?
No. They are test agents that research the way ChatGPT or Gemini do: they search, open pages and compare. The real ones may search for other words, see other pages and choose differently.

If your workspace reads with its own AI key, the agents use that key and its spending limit too. The web search itself doesn't run on your key. If the key stops working or the limit is reached, the simulation stops, and we never switch to Ansvisor's model.

## While it runs
The page shows how many tasks are done, and you can leave it: the simulation goes on without you. **You're in the queue** means many simulations are running at once: yours goes on by itself when its turn comes. Only one runs at a time for a brand. If it stops, the page says why and you can start again. If the page says no web search is set up, the person who runs your server has to add one.

## What came out of it?
**Results** opens when a simulation ends. With several tasks it starts with the one where you are chosen least, and **All tasks** lists them in that order. You can also open an earlier simulation.

- **Who did they choose?** In how many of the 100 tries you were chosen, and who else was.
- **Where did you drop out?** How many tries were left after each step, and why the others were lost. If your page didn't meet a condition, you see both numbers.
- **Which agents chose you?** The same for each agent.
- **What did agents find on the pages?** You beside those chosen most. **Not found** means the page doesn't say it; we never guess.

A task without a result says why, and isn't counted.

## How does one page do?
When two or more prompts of a simulation have the same target page, **Results** also has **Page**. It takes the latest result of each of that page's prompts, from any simulation, and shows:

- how often you were chosen on average. Prompts that only ask to learn are left out,
- who beat you most often,
- the prompts where another is ahead of you, the weakest first, and your other prompts apart. **Open** shows one in full,
- what to do first: what helps in most of the prompts.

Prompts found with **Start from a page** have that page as their target. You can also set a prompt's target page yourself.

## What could a page bring in?
With Google Analytics connected, **Page** shows what AI visits brought to it in the last 30 days: real sales, or key events if your site doesn't sell online.

Beside it is what more could come in a month if you do what we suggest. We take how much more often you would be chosen, and count half to all of that on top of today's. It uses only this page's own conversion rate and average basket. It is an estimate, not a promise.

There is no range while you aren't chosen at all, or while AI visits brought nothing on the page. Without Google Analytics you see no money, only how much more often you would be chosen.

## Results of a question
**Where could the traffic go?** shows which site each try used most. It isn't a number of visits: few people click a link in an AI answer.

**Whose name stays in mind?** shows whose name the answers write. A page can be used without its name being written, so the two are counted apart.

**Do they look you up later?** shows averages from a study, not your result. To see whether it happens to you, look at the searches for your name in Search Console, and at **AI Traffic** for the visits.

## How do I read the journey map?
**Journey map** shows the way from the task to the choice in four steps: the search, the page, the conditions and the choice. Each step lists how many tries every company was left in. The step where you lose the most is marked.

Pick an agent to see only its tries. You then also see one of them step by step: what it searched for, which pages it opened, what it found there and why it decided so. **See the way** in the results opens the map for that agent.

Agents stop at the choice. They buy nothing and send no form.

For a question the map also shows what can follow the answer. Only the first of those steps comes from your simulation. The others you can look up in Search Console and Google Analytics.

## What should I change?
Open **Suggestions** under **Results**. It lists what wasn't found on your page, or kept agents from it. What is likely to change the most comes first.

- What the agents look at but couldn't find on your page is listed too, even when writing it alone would hardly change the result. If nothing you could write helps, the page says so, and why: your price and the budget, for example.
- Add only what is true. We don't suggest a lower price or a faster delivery, only saying what you already have.
- **Create action** puts a suggestion in the Action Center. Admins and managers can do this. Once it is made, **Open action** takes you to it.
- For a question you also see the sites agents used the most, so you can be on them.

If agents can't open your page, start there: **Site Audit** checks your pages.

## What if I fixed it?
Open **What if?** and tick what you would change. The same tries are made again with only your ticks changed, and you see the numbers now and then.

If your price is over the task's budget, you can also see what would happen at the budget. That is only a try, not advice to lower it, so it never becomes a suggestion.

Nothing new is searched and your allowance stays the same. It is an estimate, not a promise: other sites change too, and AI agents don't always decide alike.

## Can I download it?
Yes. **Download all** makes an Excel file of the simulation you have open: every task with its source and basis, what was found on each page, and the suggestions.

## Can I ask in Chat or my AI app?
Yes. Ask **Chat**, or an AI app you connected with MCP, whom the agents chose, where you dropped out and what to change. You can also ask what would happen if you changed something. Reading uses nothing.

Admins and managers can also ask for new tasks:

- **Chat** shows a card with the tasks, how many they use and how many are left. Nothing starts until you approve it.
- **Your AI app** first gets the same numbers and a code for exactly those tasks, and starts nothing. It should show you the numbers and ask you. Your app may be set to go on without asking, so check its settings.

The agents that are on in **Set-up** do the tasks. From an AI app this needs the Growth plan or higher.
