# Writing documentation guidelines

How to write Hewpin's user-facing docs (`README.md`, `docs/*.md`). Read this before changing any of them. `docs/agents/wording-and-docs.md` links here.

The reader is a developer who wants to *use* Hewpin's skills in their own repo. They skim, they are mid-task, and they leave if the first screen does not answer "what is this, and how do I try it?". Maintainer material (releasing, supply chain) is not for them and must not sit in their way.

## Principles

1. **Lead with value, then action.** Say what it is and what the reader gets, show it, then give the install command. Keep what comes before the quick start to one screen of text.
2. **One page, one job.** The README is a landing page: pitch, demo, quick start, a short map of the workflow, answers to first questions, and links. Reference detail lives in `docs/`. If a README section grows past roughly a screen, move it to `docs/` and leave a one-line link.
3. **Separate the four kinds of docs** ([Diátaxis](https://diataxis.fr)). Do not mix them in one section:
   - *Tutorial / quick start*: learning by doing one small success path.
   - *How-to*: steps to reach a specific goal.
   - *Reference*: flags, config keys, files; complete, dry, scannable.
   - *Explanation*: why it works this way; the limits.

   The common failure is explanation or edge cases leaking into the quick start.
4. **Progressive disclosure.** Order by how many readers need it: install and first run, daily commands, configuration, internals, maintainers.
5. **Show, then tell.** Give a copy-pasteable command or a short example of the output before the prose that explains it.
6. **Every command must work as written.** Test it in a clean temp repo. State prerequisites (Node version, git repo) before the command, not after it fails.
7. **Be honest about status and limits.** Mark WIP and experimental features at the point of use (the README has one Support line, `docs/support.md` the table), and state limits plainly. Never promise what is untested.

## Structure of the README

In this order, for a reader who has never heard of Hewpin:

1. Title, then one line of badges: CI status, npm version and license.
2. Opening: name the developer's problem and what Hewpin does about it.
3. Demo: label the story fictional, link the interactive version and include matching text below the GIF.
4. Why: pair common reminders with Hewpin's answers. Keep verified examples separate from the fictional demo.
5. Quick start: requirements, local setup, one task, how to check the result, what the install changes and how to undo it.
6. How it works: the five stages as short numbered steps, then the commands table. The charts live in `docs/workflow.md`.
7. How it compares: what Hewpin is built around. Keep the comparison short; back claims with sources.
8. FAQ: the questions a reader asks before installing, each answered in a few lines.
9. Support: the status of each coding tool in one line, with a link to the table in `docs/support.md`.
10. Learn more: links to `docs/` pages, one line each saying what is in it.
11. Contributing, then license.

## Recording the demo

Edit `scripts/demo/story.json`, not the rendered files. Each scene has a `durationMs` and a caption. Action times and typing beats are relative to its start. Keep the total at 30,000 ms. `timeline.mjs` calculates chapter boundaries, `render.mjs` draws a moment in the film, `player.mjs` controls playback and `transcript.mjs` describes the action. Style the scenes in `film.css` and the controls in `player.css` in the same folder.

From the checkout, with Node 22.14 or later:

1. To play the demo offline, run `node scripts/demo-pages.mjs` and open `demo-site/index.html` in your browser. For a preview with desktop and phone layout controls, run `node scripts/demo-preview.mjs` and open `research/hewpin-demo.html`. Neither needs a server or updates public files.
2. To regenerate `docs/assets/demo.gif` and `docs/assets/demo-session.txt`, install Firefox, [geckodriver](https://github.com/mozilla/geckodriver/releases) and [FFmpeg](https://ffmpeg.org/download.html) (including `ffprobe`) on PATH. Run `node scripts/record-demo.mjs`. It seeks the same player in headless Firefox and checks the frame count, duration and 2,000,000-byte limit before replacing the assets. Browser, fonts and encoder versions can affect the bytes. On failure check the reported tool or reduce encoding cost in `scripts/record-demo.mjs`; don't trim the story.
3. Copy the generated text verbatim into the README fold-out. Run `npm test` to check the committed GIF, transcript and README against the story. Watch a full loop of the GIF and the page at phone and desktop widths. Check all six chapters start playing, Enter sends too soon, the locked test survives, the new chat recovers the decision, and the two-line punchline and closing title are readable. Load the page with and without the browser's reduced-motion preference: it should start playing in full motion both times. Try pause, replay, seek and keyboard navigation. Switch to reduced motion and check that playback pauses until you restart it. Compare the page transcript with the text file.
4. To check a change in isolation, copy `scripts/` and `README.md` to a scratch folder. Change a caption and shift time between two scenes there, rebuild all three outputs and check the new text and chapter boundary in each. Never commit generated HTML or scratch files.

### Deploy and verify the demo

The [Pages workflow](../.github/workflows/pages.yml) runs for pushes to `main` that change `scripts/demo/`, `scripts/demo-preview.mjs`, `scripts/demo-pages.mjs`, `scripts/wait-for-push-ci.sh` or the Pages workflow itself. It deploys only after push CI passes for that exact commit. The workflow supplies the repository for the GitHub and Install Hewpin links and uploads only `demo-site/index.html`.

[GitHub checks only the first 300 changed files](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax-for-github-actions#git-diff-comparisons) against the path filters. If generating the diff times out or a push contains more than 1,000 commits, GitHub runs the workflow regardless of paths. If a large change skips deployment, get approval and dispatch **Publish the Hewpin demo** on `main`. With approval, you can also retry a failed Pages run.

Open `https://xuansontrinh.github.io/hewpin/` in a private window. Repeat the playback and transcript checks, follow GitHub to the repository and Install Hewpin to its Quick start, and check for failed requests.

## Writing style

- Second person, active voice, present tense: "Run `hewpin init`", not "The init command may be run".
- Short sentences, one idea each. Cut filler ("simply", "just", "please note").
- Descriptive headings that name the task or the thing ("Install into your repo"), so the table of contents or a skim works as navigation.
- Prefer lists and tables to paragraphs for options, flags and steps. Prefer a paragraph to a list when explaining a reason.
- Define a term once, at first use, and use the same word everywhere (for example *task file*, *locked tests*, *tier*).
- Use relative links between docs. Link to the one canonical place instead of repeating content; duplicated facts drift.
- Code blocks always carry a language tag (`bash`, `json`). Inline code for commands, flags, paths and keys.
- Badges and screenshots only when they carry information; never decorative.
- No emoji headings, no marketing adjectives.
- Use the terms in [`GLOSSARY.md`](../GLOSSARY.md), one term for each idea; never a second word for a glossary term.

## Keeping docs correct

- Update docs in the same change as the behavior (see the sync rule in [`docs/agents/wording-and-docs.md`](agents/wording-and-docs.md): `README.md`, `HELP` in `src/cli.ts`, install summary in `src/commands/init.ts`).
- Phrase assertions in `test/*.test.ts` read `README.md` and most pages in `docs/`. When you move text between files, move or update the assertion too.
- Do not leave stale statements: delete or fix rather than add a "note: this changed".
- Before finishing a docs change, check: does the first screen of the README answer what / why / how to try? Do all relative links resolve? Does each command run?

## Sources

- [Diátaxis framework](https://diataxis.fr): the four documentation types.
- Common README guidance (lead with value, short tested quick start, predictable section order, link out for depth), consolidated from community guides such as [How to write a 4000 stars GitHub README](https://www.daytona.io/dotfiles/how-to-write-4000-stars-github-readme-for-your-project) and [8 README mistakes](https://dev.to/ofershap/8-readme-mistakes-killing-your-github-stars-and-how-to-fix-them-ong).
