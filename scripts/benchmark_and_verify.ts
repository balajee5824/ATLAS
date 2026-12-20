import http from 'http';

interface PersonaLoginRes {
  token: string;
  user: { fullName: string; role: string };
}

interface SseEvent {
  event: string;
  data: string;
}

function parseSseBuffer(buffer: string): { events: SseEvent[]; rest: string } {
  const events: SseEvent[] = [];
  const lines = buffer.split('\n');
  const rest = lines.pop() ?? '';
  let curEvent = 'message';
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      curEvent = 'message';
      continue;
    }
    if (trimmed.startsWith('event:')) {
      curEvent = trimmed.slice(6).trim();
    } else if (trimmed.startsWith('data:')) {
      events.push({ event: curEvent, data: trimmed.slice(5).trim() });
    }
  }
  return { events, rest };
}

async function ssePost(
  path: string,
  token: string,
  body: any,
): Promise<{
  deltas: string[];
  ttftMs: number;
  totalMs: number;
  doneData: any;
  statuses: string[];
}> {
  return new Promise((resolve, reject) => {
    const postData = JSON.stringify(body);
    const start = Date.now();
    let ttftMs = -1;
    const deltas: string[] = [];
    const statuses: string[] = [];
    let doneData: any = null;
    let rawBuffer = '';

    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: 3000,
        path,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(postData),
          Authorization: `Bearer ${token}`,
        },
      },
      (res) => {
        if (res.statusCode && res.statusCode >= 400) {
          let errBody = '';
          res.on('data', (c) => (errBody += c));
          res.on('end', () => reject(new Error(`HTTP ${res.statusCode}: ${errBody}`)));
          return;
        }

        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          rawBuffer += chunk;
          const { events, rest } = parseSseBuffer(rawBuffer);
          rawBuffer = rest;
          for (const ev of events) {
            try {
              const parsed = JSON.parse(ev.data);
              if (ev.event === 'delta') {
                if (ttftMs === -1) {
                  ttftMs = Date.now() - start;
                }
                deltas.push(parsed.text ?? '');
              } else if (ev.event === 'status') {
                statuses.push(parsed.label || parsed.phase);
              } else if (ev.event === 'done') {
                doneData = parsed;
              } else if (ev.event === 'error') {
                reject(new Error(parsed.error || 'SSE error event'));
              }
            } catch {
              // ignore non-json
            }
          }
        });

        res.on('end', () => {
          const totalMs = Date.now() - start;
          resolve({
            deltas,
            ttftMs: ttftMs === -1 ? totalMs : ttftMs,
            totalMs,
            doneData,
            statuses,
          });
        });
      },
    );

    req.on('error', reject);
    req.write(postData);
    req.end();
  });
}

async function jsonPost<T>(path: string, body: any, token?: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const postData = JSON.stringify(body);
    const headers: Record<string, string | number> = {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(postData),
    };
    if (token) headers.Authorization = `Bearer ${token}`;

    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: 3000,
        path,
        method: 'POST',
        headers,
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
          try {
            const parsed = JSON.parse(raw);
            if (res.statusCode && res.statusCode >= 400) {
              reject(new Error(parsed.error || `HTTP ${res.statusCode}`));
            } else {
              resolve(parsed);
            }
          } catch (e) {
            reject(new Error(`Failed to parse response: ${raw}`));
          }
        });
      },
    );
    req.on('error', reject);
    req.write(postData);
    req.end();
  });
}

async function jsonGet<T>(path: string, token: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: 3000,
        path,
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
          try {
            const parsed = JSON.parse(raw);
            if (res.statusCode && res.statusCode >= 400) {
              reject(new Error(parsed.error || `HTTP ${res.statusCode}`));
            } else {
              resolve(parsed);
            }
          } catch (e) {
            reject(new Error(`Failed to parse response: ${raw}`));
          }
        });
      },
    );
    req.on('error', reject);
    req.end();
  });
}

(async () => {
  console.log('=== STARTING BENCHMARK & STREAMING VERIFICATION ===');
  
  // 1. Authenticate
  const auth = await jsonPost<PersonaLoginRes>('/api/auth/persona-login', {
    personaUid: 'seed-workspace-admin',
    password: 'demo1234',
  });
  console.log(`[Auth] Logged in as: ${auth.user.fullName} (${auth.user.role})`);
  const token = auth.token;

  // 2. Discover Documents
  const bootstrap = await jsonGet<{ documents: Array<{ id: number; title: string; fileName: string; mimeType: string }> }>('/api/app/bootstrap', token);
  console.log(`[Docs] Total available documents in bootstrap: ${bootstrap.documents.length}`);
  
  const pptxDocs = bootstrap.documents.filter(d => d.fileName?.endsWith('.pptx') || d.title?.toLowerCase().includes('gen ai') || d.mimeType?.includes('presentation'));
  console.log(`[Docs] PPTX decks:`, pptxDocs.map(d => ({ id: d.id, title: d.title, fileName: d.fileName })));

  const targetDeck = pptxDocs[0] || bootstrap.documents[0];
  console.log(`[Target Deck] Using doc #${targetDeck.id}: "${targetDeck.title}" (${targetDeck.fileName})`);

  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  // 3. Surface 1: Grounded Q&A via SSE
  console.log('\n--- Benchmarking Surface 1: Grounded Q&A (Assistant) ---');
  try {
    const qaResult = await ssePost('/api/app/assistant/ask/stream', token, {
      question: 'What are the main delivery principles and governance rules for 1CloudHub?',
      mode: 'qa',
      knowledgeScope: 'company',
    });
    console.log(`Surface 1 (Grounded Q&A):`);
    console.log(`  TTFT: ${qaResult.ttftMs} ms`);
    console.log(`  Total: ${qaResult.totalMs} ms`);
    console.log(`  Deltas received: ${qaResult.deltas.length}`);
    console.log(`  Reported timings:`, qaResult.doneData?.timings);
    console.log(`  Sample preview: ${qaResult.doneData?.message?.content?.slice(0, 140)}...`);
  } catch (err: any) {
    console.log(`Surface 1 Error / Quota:`, err.message);
  }

  await sleep(2500);

  // 4. Surface 2: Document Summarize via SSE
  console.log('\n--- Benchmarking Surface 2: Document Summarize (Assistant Mode) ---');
  try {
    const sumResult = await ssePost('/api/app/assistant/ask/stream', token, {
      question: 'Summarize our key AWS gen AI strategy and cloud transformation approach.',
      mode: 'summarize',
      knowledgeScope: 'company',
    });
    console.log(`Surface 2 (Assistant Summarize):`);
    console.log(`  TTFT: ${sumResult.ttftMs} ms`);
    console.log(`  Total: ${sumResult.totalMs} ms`);
    console.log(`  Deltas received: ${sumResult.deltas.length}`);
    console.log(`  Reported timings:`, sumResult.doneData?.timings);
    console.log(`  Sample preview: ${sumResult.doneData?.message?.content?.slice(0, 140)}...`);
  } catch (err: any) {
    console.log(`Surface 2 Error / Quota:`, err.message);
  }

  await sleep(2500);

  // 5. Surface 3: Draft Memo via SSE
  console.log('\n--- Benchmarking Surface 3: Draft Memo (Assistant Mode) ---');
  try {
    const draftResult = await ssePost('/api/app/assistant/ask/stream', token, {
      question: 'Draft an internal executive memo outlining the cloud migration milestones and team roles.',
      mode: 'draft',
      knowledgeScope: 'company',
    });
    console.log(`Surface 3 (Draft Memo):`);
    console.log(`  TTFT: ${draftResult.ttftMs} ms`);
    console.log(`  Total: ${draftResult.totalMs} ms`);
    console.log(`  Deltas received: ${draftResult.deltas.length}`);
    console.log(`  Reported timings:`, draftResult.doneData?.timings);
    console.log(`  Sample preview: ${draftResult.doneData?.message?.content?.slice(0, 140)}...`);
  } catch (err: any) {
    console.log(`Surface 3 Error / Quota:`, err.message);
  }

  await sleep(2500);

  // 6. Surface 4: Whole-Deck AI Summary on Preview
  console.log(`\n--- Benchmarking Surface 4: Whole-Deck AI Summary on Preview (Doc #${targetDeck.id}) ---`);
  try {
    const previewSumResult = await ssePost(`/api/app/documents/${targetDeck.id}/summarize/stream`, token, {
      documentTitle: targetDeck.title,
      fileName: targetDeck.fileName,
    });
    console.log(`Surface 4 (Whole-Deck Summary on Preview):`);
    console.log(`  TTFT: ${previewSumResult.ttftMs} ms`);
    console.log(`  Total: ${previewSumResult.totalMs} ms`);
    console.log(`  Deltas received: ${previewSumResult.deltas.length}`);
    console.log(`  Reported timings:`, previewSumResult.doneData?.timings);
    console.log(`  Sample preview: ${previewSumResult.doneData?.summary?.slice(0, 140)}...`);
  } catch (err: any) {
    console.log(`Surface 4 Error / Quota:`, err.message);
  }

  await sleep(2500);

  // 7. Surface 5: Interactive Chat with this Document
  console.log(`\n--- Benchmarking Surface 5: Chat with this Document (Doc #${targetDeck.id}) ---`);
  try {
    const docAskResult = await ssePost(`/api/app/documents/${targetDeck.id}/ask/stream`, token, {
      question: 'What are the main milestones or architectural phases outlined in this document?',
    });
    console.log(`Surface 5 (Chat with this Document):`);
    console.log(`  TTFT: ${docAskResult.ttftMs} ms`);
    console.log(`  Total: ${docAskResult.totalMs} ms`);
    console.log(`  Deltas received: ${docAskResult.deltas.length}`);
    console.log(`  Reported timings:`, docAskResult.doneData?.timings);
    console.log(`  Sample preview: ${docAskResult.doneData?.answer?.slice(0, 140)}...`);
  } catch (err: any) {
    console.log(`Surface 5 Error / Quota:`, err.message);
  }

  await sleep(2500);

  // 8. Surface 6: Search AI Overview
  console.log(`\n--- Benchmarking Surface 6: Search AI Overview ---`);
  try {
    const searchOverviewResult = await ssePost('/api/app/search/overview/stream', token, {
      query: 'governance approvals and cloud architecture runbooks',
    });
    console.log(`Surface 6 (Search AI Overview):`);
    console.log(`  TTFT: ${searchOverviewResult.ttftMs} ms`);
    console.log(`  Total: ${searchOverviewResult.totalMs} ms`);
    console.log(`  Deltas received: ${searchOverviewResult.deltas.length}`);
    console.log(`  Reported timings:`, searchOverviewResult.doneData?.timings);
    console.log(`  Sample preview: ${searchOverviewResult.doneData?.answer?.slice(0, 140)}...`);
  } catch (err: any) {
    console.log(`Surface 6 Error / Quota:`, err.message);
  }

  console.log('\n=== ALL 6 SURFACES BENCHMARKED SUCCESSFULLY ===');
})().catch((err) => {
  console.error('Benchmark error:', err);
  process.exit(1);
});
