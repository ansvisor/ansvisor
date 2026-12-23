# Prompt library

Ready-made prompts by industry, for brands that start from an empty list. The app offers them under **Prompts › Add prompt › From the library**: a person picks an industry, previews its prompts, ticks the ones that fit and adds them.

Anyone can add an industry or improve an existing one. It is a good first pull request: one YAML file, no code.

## A file

One file per industry: `prompts/library/<industry>.yml`, named in kebab-case (`ecommerce-fashion.yml`).

```yaml
# yaml-language-server: $schema=./schema.json
industry: SaaS
language: en
category_example: project management software
prompts:
  - text: What is {category} and how does it work?
    stage: TOFU
    topic: Getting started
  - text: What are the best alternatives to {brand}?
    stage: MOFU
    topic: Alternatives
  - text: Is {brand} worth the price?
    stage: BOFU
```

| Field              | Required | What it is                                                                                              |
| ------------------ | -------- | ------------------------------------------------------------------------------------------------------- |
| `industry`         | yes      | The industry's name, as the picker shows it. At most 60 characters.                                     |
| `language`         | yes      | The language of the prompts: `en`, `de`, `pt-BR`.                                                       |
| `category_example` | no       | An example of what `{category}` stands for, shown as a hint. Word it so your prompts read well with it. |
| `prompts`          | yes      | 20 to 40 prompts.                                                                                       |
| `prompts[].text`   | yes      | The question, as a person would type it into an AI assistant. 10 to 200 characters.                     |
| `prompts[].stage`  | yes      | `TOFU`, `MOFU` or `BOFU` (see below).                                                                   |
| `prompts[].topic`  | no       | The topic the prompt is grouped under when it is added. At most 60 characters.                          |

[`schema.json`](schema.json) is the JSON Schema of a file. The first line of the example makes editors with the YAML language server check the file as you type.

## Placeholders

A text may hold two placeholders, filled in before the prompt is added:

- `{brand}`: the brand's name.
- `{category}`: what the brand sells, in a few words, typed by the person in the picker (`project management software`, `jeans`). Decide whether your file's category is a plural (`jeans`, `business bank accounts`) or a mass noun (`project management software`), write every prompt for that form, and set `category_example` to match: "What are the best {category}" reads well with one and badly with the other.

Any other `{name}` fails the test. A prompt needs neither: "Is travel insurance worth it for a short trip?" is fine as it is.

Put the text in quotes when it starts with a placeholder or holds a colon followed by a space, as YAML reads those differently:

```yaml
- text: "{brand} vs its competitors: which is better?"
```

## Funnel stages

| Stage  | The person is…             | Typical questions                          | In the app |
| ------ | -------------------------- | ------------------------------------------ | ---------- |
| `TOFU` | learning about the subject | how-to, what-is, problem-solving           | Learn      |
| `MOFU` | comparing options          | X vs Y, alternatives, pros and cons        | Compare    |
| `BOFU` | choosing what to buy       | best-of, recommendations, "is it worth it" | Choose     |

A file has at least one prompt of each stage; about a third of each works well.

## Writing good prompts

- Write what a buyer in the industry really asks an AI assistant, in their words, as a full question.
- Keep a prompt about one thing. Leave out years, prices and place names that will date it or fit only some brands.
- Name no real company: use `{brand}` for the brand itself, and let the AI name the others.
- Don't repeat a prompt within the file. Case and spacing don't make two prompts different.

## Adding an industry

1. Copy an existing file to `prompts/library/<your-industry>.yml` and rewrite it. For an existing industry in another language, add the language to the name (`saas-de.yml`) and set `language`.
2. The web app can't read this folder, so the files are copied into `web/src/lib/prompt-library/library.json`. Refresh it and run the checks:

   ```bash
   cd web
   yarn install
   yarn test -u src/lib/prompt-library
   ```

   The test checks every file against `schema.json`, and that no prompt repeats, every placeholder is known, every stage is covered and every filled-in prompt fits the app's 500-character limit. It fails in CI while `library.json` is out of date.

3. Commit your `.yml` file together with `library.json`, and open a pull request (see [CONTRIBUTING.md](../../CONTRIBUTING.md)).

## How the app adds them

The picked prompts go in through the same import as **Bulk import**: the plan's prompt limit holds (prompts past it are saved as **Waiting · plan full**), a prompt the brand already tracks is left out, and each prompt keeps its funnel stage. A prompt's `topic` is created for the brand when it has none by that name, unless the person puts every prompt under one of their own topics.
