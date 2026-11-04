const { generateText } = require('ai');
const { createGroq } = require('@ai-sdk/groq');

const groq = createGroq({ apiKey: process.env.GROQ_API_KEY });
const LLM_MODEL = process.env.LLM_MODEL || 'openai/gpt-oss-120b';

function isSafeUrl(urlStr) {
  try {
    const u = new URL(urlStr);
    if (!['http:', 'https:'].includes(u.protocol)) return false;
    const h = u.hostname.toLowerCase();
    if (h === 'localhost' || h === '127.0.0.1' || h === '::1') return false;
    if (h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.localhost')) return false;
    if (/^10\./.test(h) || /^192\.168\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h)) return false;
    return true;
  } catch { return false; }
}

async function fetchPage(url) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; VouchMetricsBot/1.0; +https://vouchmetrics.com)',
        'Accept': 'text/html,application/xhtml+xml,*/*',
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
    return await res.text();
  } finally {
    clearTimeout(timeout);
  }
}

function stripHtml(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function llmExtractJobs(pageText, sourceUrl) {
  const prompt = `You are parsing a company careers/jobs listing page. Extract all job openings from the text below.

For each job return an object with these fields:
- title: job title (required, string)
- location: location string or null
- employment_type: one of "Full-time","Part-time","Contract","C2C","W2" or null
- salary_range: compensation/salary string or null
- description: 1-3 sentence summary of the role or null
- responsibilities: newline-separated list of key responsibilities or null
- requirements: newline-separated list of qualifications/requirements or null
- source_url: the direct URL to this specific job's detail page if present in the text, or null

Return ONLY a valid JSON array. No explanation, no markdown. If no jobs are found, return [].

Source page URL: ${sourceUrl}
Page text:
${pageText.slice(0, 14000)}`;

  const { text } = await generateText({ model: groq(LLM_MODEL), prompt });
  const cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  try {
    const result = JSON.parse(cleaned);
    return Array.isArray(result) ? result : [];
  } catch {
    return [];
  }
}

async function scrapeCareersSite(careersUrl) {
  if (!isSafeUrl(careersUrl)) throw new Error('URL not allowed');

  // Step 1: fetch and parse the listing page
  const listingHtml = await fetchPage(careersUrl);
  const listingText = stripHtml(listingHtml);
  let jobs = await llmExtractJobs(listingText, careersUrl);

  if (!jobs.length) return [];

  // Step 2: for jobs missing detail (no responsibilities/requirements) that have a source_url,
  // fetch each detail page and re-extract. Cap at 5 to keep response time reasonable.
  const jobsNeedingDetail = jobs
    .filter(j => j.source_url && isSafeUrl(j.source_url) && j.source_url !== careersUrl && !j.responsibilities && !j.requirements)
    .slice(0, 5);

  if (jobsNeedingDetail.length) {
    const detailResults = await Promise.allSettled(
      jobsNeedingDetail.map(async job => {
        const html = await fetchPage(job.source_url);
        const text = stripHtml(html);
        const details = await llmExtractJobs(text, job.source_url);
        const detail = details[0];
        return detail ? { ...job, ...detail, source_url: job.source_url } : job;
      })
    );

    const urlToDetail = {};
    detailResults.forEach((r, i) => {
      if (r.status === 'fulfilled' && r.value) {
        urlToDetail[jobsNeedingDetail[i].source_url] = r.value;
      }
    });

    jobs = jobs.map(j => (j.source_url && urlToDetail[j.source_url]) ? urlToDetail[j.source_url] : j);
  }

  return jobs;
}

module.exports = { scrapeCareersSite };
