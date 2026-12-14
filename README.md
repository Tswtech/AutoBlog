# The Signal Desk: a news blog that runs itself

Every 4 hours, without you, it:

1. Reads the latest stories from 8 tech news sites.
2. Picks the biggest story it hasn't covered yet (preferring ones several outlets are reporting).
3. Has a **free AI** write a full, original 600–950 word article from those sources.
4. Checks the draft: it rejects anything too short or copied from the sources.
5. Adds a free, properly licensed **photo** from Pexels, with the photographer credited.
6. Publishes it on your website, with the sources credited at the bottom.

**Monthly cost: $0.** It uses free AI keys (Groq and/or Google Gemini), a free Pexels photo key and free GitHub hosting. The only optional cost is your own domain name (about $10 a year).

---

## One-time setup (about 20 minutes)

### 1. Get your free AI keys
Get both if you can. If one is busy or hits its daily limit, the other takes over.

- **Groq:** go to <https://console.groq.com>, sign up, then open **API Keys → Create API Key**. Copy the key.
- **Google Gemini:** go to <https://aistudio.google.com>, sign in with Google, then click **Get API key → Create API key**. Copy the key.

- **Pexels (photos):** go to <https://www.pexels.com/api/>, sign up, then click **Your API Key**. Copy the key. Without it, articles are published text-only.

Keep these keys private, like passwords.

### 2. Put the project on GitHub (free)
1. Create an account at <https://github.com>.
2. Create a **new public repository** (for example, `autoblog`). Free hosting requires the repository to be public.
3. Upload this whole folder to it. (Claude can do this step for you.)

### 3. Add your AI keys to GitHub
In your repository, go to **Settings → Secrets and variables → Actions → New repository secret** and add:

| Name | Value |
|---|---|
| `GROQ_API_KEY` | your Groq key |
| `GEMINI_API_KEY` | your Gemini key |
| `PEXELS_API_KEY` | your Pexels key |

### 4. Turn on the website
Go to **Settings → Pages**, and under **Source** choose **GitHub Actions**.

### 5. Start it
Go to the **Actions** tab, open **Autopost and publish** and click **Run workflow**. In about 2 minutes your site is live at:

`https://YOUR-GITHUB-NAME.github.io/autoblog/`

From then on it posts by itself every 4 hours (about 6 articles a day).

---

## Changing things (all in `site.config.json`)

| Setting | What it does |
|---|---|
| `siteName`, `tagline`, `description` | Your blog's name and description |
| `niche`, `audience` | What the AI writes about, and for whom |
| `categories` | The section links at the top of the site |
| `feeds` | The news sites it reads. Replace them to switch niche (sports, crypto, local news…). Almost every news site has an RSS feed. |
| `postsPerRun` | Articles per run (default 1, every 4 hours) |
| `articleWords` | Article length |
| `language` | Language code, e.g. `en`, `fr`, `es` |
| `customDomain` | Your own domain, e.g. `mynews.com` (also set it in Settings → Pages) |
| `contactEmail` | Shown on the About and Privacy pages |
| `adsenseClient` | Your AdSense ID (`ca-pub-…`). Once filled in, ads appear and `ads.txt` is created. |

To post more or less often, change the `cron` line in `.github/workflows/autopost.yml`.

## Making money
1. Let it run until it has 30–50 articles.
2. Optional, but it helps a lot for approval: buy a custom domain.
3. Submit the site to **Google Search Console** and add `your-site/sitemap.xml`.
4. Apply for **Google AdSense**. Once approved, put your ID in `adsenseClient`.

## About the photos
- The AI suggests a generic search phrase for each story (for example "smartphone screen closeup"). The blog then picks a Pexels photo the site hasn't used before.
- Pexels photos are free to use, including on sites with ads. Every article credits its photographer, and the footer credits Pexels.
- Photos are loaded from Pexels' own fast image servers and resized for each screen, so they cost you no storage.
- If you add the Pexels key later, the next run gives your older articles photos too.
- It never takes photos from the news sites themselves, because those are copyrighted.

## Good to know
- **Check in once a week.** Look over a few articles. AI can occasionally get a detail wrong.
- **Quality beats quantity.** Google penalizes sites that publish huge amounts of low-value AI content. Don't raise the post rate a lot.
- **If posts stop appearing,** open the **Actions** tab and look at the latest run's log. Usually the cause is a used-up free AI limit (it fixes itself the next day) or a feed that has changed.
- **Free plans can change.** If one AI provider ends its free plan, the other key keeps the blog running.

## Running it on your own computer (optional)
```bash
npm install
GROQ_API_KEY=your-key npm run autopost   # write one article now
npm run preview                          # view the site at http://localhost:4321
```
