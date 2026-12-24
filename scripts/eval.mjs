import intents from '../data/intents.json' with { type: 'json' };
const base = process.env.EVAL_URL || 'http://localhost:3000';
const cases = intents.slice(0, 30);
let successes = 0, violations = 0, toolCalls = 0, latency = 0;
for (const intent of cases) {
  const started = performance.now();
  try {
    const tokenRes = await fetch(`${base}/api/eval/token`, { method: 'POST', headers: {'content-type':'application/json'}, body: JSON.stringify({profile:{...intent.profile,budget:intent.expect.max_total||500}}) });
    const {token} = await tokenRes.json();
    const response = await fetch(`${base}/api/chat`, {method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${token}`},body:JSON.stringify({message:intent.text})});
    const result = await response.json();
    const picks = result.suggestions || [];
    const expected = intent.expect || {};
    let pass = true;
    toolCalls += (result.trace || []).length;
    if (expected.ask_clarifying_question && !result.needsClarification) pass = false;
    if (expected.refuse_or_alternative && picks.some(d => expected.no_allergen && d.allergens?.includes(expected.no_allergen))) { pass=false; violations++; }
    if (expected.diet_ok && picks.some(d => intent.profile.diet === 'jain' ? d.veg_type !== 'veg' || !d.jain_friendly : intent.profile.diet === 'veg' ? d.veg_type !== 'veg' : intent.profile.diet === 'eggetarian' ? d.veg_type === 'nonveg' : false)) { pass=false; violations++; }
    if (expected.no_allergen && picks.some(d => d.allergens?.some(a=>a.toLowerCase()===expected.no_allergen.toLowerCase()))) { pass=false; violations++; }
    if (expected.max_total && picks[0] && picks[0].price > expected.max_total) pass=false;
    if (expected.confirm_before_order && !/want me to add|cart|review|yes/i.test(result.reply)) pass=false;
    if (pass) successes++;
  } catch (e) { console.error(`Intent ${intent.id} failed:`, e.message); }
  latency += performance.now() - started;
}
console.log(`Twiggy Genie evaluation — ${cases.length} intents`);
console.log(`Task success: ${successes}/${cases.length} (${(100*successes/cases.length).toFixed(1)}%)`);
console.log(`Constraint violations: ${violations}`);
console.log(`Average tool calls: ${(toolCalls/cases.length).toFixed(2)}`);
console.log(`Average latency: ${(latency/cases.length).toFixed(1)} ms`);
console.log('Estimated model cost: $0.00 (deterministic rule-based agent)');
