(function() {
    'use strict';

    const $ = s => document.querySelector(s);
    const $$ = s => document.querySelectorAll(s);
    const BASE = 'data/';

    let meta = null;
    const searchCache = {};
    const detailCache = {};
    let currentView = 'intro';

    // State abbreviation map
    const STATE_NAMES = {
        AL:'Alabama',AK:'Alaska',AZ:'Arizona',AR:'Arkansas',CA:'California',
        CO:'Colorado',CT:'Connecticut',DE:'Delaware',FL:'Florida',GA:'Georgia',
        HI:'Hawaii',ID:'Idaho',IL:'Illinois',IN:'Indiana',IA:'Iowa',
        KS:'Kansas',KY:'Kentucky',LA:'Louisiana',ME:'Maine',MD:'Maryland',
        MA:'Massachusetts',MI:'Michigan',MN:'Minnesota',MS:'Mississippi',
        MO:'Missouri',MT:'Montana',NE:'Nebraska',NV:'Nevada',NH:'New Hampshire',
        NJ:'New Jersey',NM:'New Mexico',NY:'New York',NC:'North Carolina',
        ND:'North Dakota',OH:'Ohio',OK:'Oklahoma',OR:'Oregon',PA:'Pennsylvania',
        RI:'Rhode Island',SC:'South Carolina',SD:'South Dakota',TN:'Tennessee',
        TX:'Texas',UT:'Utah',VT:'Vermont',VA:'Virginia',WA:'Washington',
        WV:'West Virginia',WI:'Wisconsin',WY:'Wyoming',DC:'District of Columbia',
        PR:'Puerto Rico',VI:'Virgin Islands',GU:'Guam',AS:'American Samoa',
        MP:'Northern Mariana Islands',AA:'Armed Forces Americas',AE:'Armed Forces Europe',
        AP:'Armed Forces Pacific'
    };

    // ── Init ──
    async function init() {
        try {
            const resp = await fetch(BASE + 'meta.json');
            meta = await resp.json();
            renderIntro();
            populateStates();
        } catch (e) {
            $('#search-status').textContent = 'Error loading data.';
        }

        // Tab switching
        $$('.tab').forEach(tab => {
            tab.addEventListener('click', () => {
                $$('.tab').forEach(t => t.classList.remove('active'));
                $$('.search-panel').forEach(p => p.classList.remove('active'));
                tab.classList.add('active');
                const panel = tab.dataset.tab;
                $(`#${panel}-search`).classList.add('active');
                showIntro();
            });
        });

        // Company search
        let debounce;
        $('#search-input').addEventListener('input', e => {
            clearTimeout(debounce);
            debounce = setTimeout(() => searchCompany(e.target.value.trim()), 200);
        });

        // ZIP search
        $('#zip-input').addEventListener('input', e => {
            const val = e.target.value.replace(/\D/g, '').slice(0, 5);
            e.target.value = val;
            if (val.length >= 3) {
                searchZip(val);
            } else {
                showIntro();
            }
        });

        // State select
        $('#state-select').addEventListener('change', e => {
            if (e.target.value) {
                searchState(e.target.value);
            } else {
                showIntro();
            }
        });

        // Back button
        $('#back-btn').addEventListener('click', () => {
            $('#detail').classList.add('hidden');
            $('#results').classList.remove('hidden');
            currentView = 'results';
        });
    }

    // ── Render intro ──
    function renderIntro() {
        if (!meta) return;
        $('#stat-complaints').textContent = fmt(meta.total_complaints);
        $('#stat-companies').textContent = fmt(meta.total_companies);
        // "40% Report Debt Not Owed"
        const notOwed = meta.issues.find(i => i.name.includes('not owed'));
        if (notOwed) {
            const pct = Math.round(notOwed.count / meta.total_complaints * 100);
            $('#stat-top-issue').textContent = pct + '%';
        }

        // Trend chart
        renderTrendChart(meta.year_counts, '#trend-chart');
    }

    function renderTrendChart(yearCounts, selector) {
        const el = document.querySelector(selector);
        if (!el || !yearCounts) return;

        const years = Object.keys(yearCounts).sort();
        const vals = years.map(y => yearCounts[y]);
        const maxVal = Math.max(...vals);
        if (maxVal === 0) return;

        const w = 100; // viewBox %
        const h = 120;
        const pad = { top: 15, bottom: 20, left: 5, right: 5 };
        const chartW = w - pad.left - pad.right;
        const chartH = h - pad.top - pad.bottom;
        const barW = Math.min(chartW / years.length * 0.7, 6);
        const gap = chartW / years.length;

        let svg = `<svg class="chart-svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">`;
        years.forEach((y, i) => {
            const x = pad.left + gap * i + (gap - barW) / 2;
            const barH = (vals[i] / maxVal) * chartH;
            const barY = pad.top + chartH - barH;
            svg += `<rect class="chart-bar" x="${x}" y="${barY}" width="${barW}" height="${barH}">`;
            svg += `<title>${y}: ${fmt(vals[i])} complaints</title></rect>`;
            // Year label (show every other for space)
            if (i % 2 === 0 || years.length <= 8) {
                svg += `<text class="chart-label" x="${x + barW/2}" y="${h - 3}">'${y.slice(2)}</text>`;
            }
        });
        svg += '</svg>';
        el.innerHTML = svg;
    }

    function populateStates() {
        if (!meta || !meta.top_states) return;
        const sel = $('#state-select');
        // Sort states alphabetically
        const states = meta.top_states.map(s => s.state).sort();
        // Add all known states
        const allStates = Object.keys(STATE_NAMES).sort();
        allStates.forEach(code => {
            const name = STATE_NAMES[code] || code;
            const st = meta.top_states.find(s => s.state === code);
            const count = st ? ` (${fmt(st.count)})` : '';
            const opt = document.createElement('option');
            opt.value = code;
            opt.textContent = `${name}${count}`;
            sel.appendChild(opt);
        });
    }

    // ── Company search ──
    async function searchCompany(query) {
        if (!query || query.length < 2) { showIntro(); return; }

        const letter = query[0].toUpperCase();
        const shardKey = letter.match(/[A-Z]/) ? letter.toLowerCase() : 'other';

        let data = searchCache[shardKey];
        if (!data) {
            try {
                const resp = await fetch(`${BASE}search/search_${shardKey}.json`);
                if (!resp.ok) { showNoResults(query); return; }
                data = await resp.json();
                searchCache[shardKey] = data;
            } catch (e) { showNoResults(query); return; }
        }

        const q = query.toLowerCase();
        const matches = data.filter(d => d.n.toLowerCase().includes(q));
        matches.sort((a, b) => {
            // Exact start match first
            const aStarts = a.n.toLowerCase().startsWith(q) ? 0 : 1;
            const bStarts = b.n.toLowerCase().startsWith(q) ? 0 : 1;
            if (aStarts !== bStarts) return aStarts - bStarts;
            return b.t - a.t;
        });

        showResults(matches.slice(0, 50), `${matches.length} result${matches.length !== 1 ? 's' : ''} for "${query}"`);
    }

    // ── ZIP search ──
    async function searchZip(zip) {
        const zip3 = zip.slice(0, 3);
        const cacheKey = 'zip_' + zip3;

        let data = searchCache[cacheKey];
        if (!data) {
            try {
                const resp = await fetch(`${BASE}zips/${zip3}.json`);
                if (!resp.ok) { showNoResults(`ZIP ${zip}`); return; }
                data = await resp.json();
                searchCache[cacheKey] = data;
            } catch (e) { showNoResults(`ZIP ${zip}`); return; }
        }

        const entries = (data.companies || []).map(c => ({
            n: c.n, t: c.t, tp: c.tp, y: {}
        }));

        showResults(entries, `${fmt(data.total)} complaints near ZIP ${zip} — ${entries.length} companies`);
    }

    // ── State search ──
    async function searchState(stateCode) {
        const cacheKey = 'state_' + stateCode;

        let data = searchCache[cacheKey];
        if (!data) {
            try {
                const resp = await fetch(`${BASE}states/${stateCode.toLowerCase()}.json`);
                if (!resp.ok) { showNoResults(stateCode); return; }
                data = await resp.json();
                searchCache[cacheKey] = data;
            } catch (e) { showNoResults(stateCode); return; }
        }

        const stateName = STATE_NAMES[stateCode] || stateCode;
        const entries = (data.top_companies || []).map(c => ({
            n: c.n, t: c.t, tp: c.tp, y: {}
        }));

        showResults(entries, `${stateName}: ${fmt(data.total)} complaints from ${fmt(data.all_count)} companies (showing top ${entries.length})`);
    }

    // ── Show results ──
    function showResults(entries, statusText) {
        const container = $('#results');
        const intro = $('#intro');
        const detail = $('#detail');

        detail.classList.add('hidden');
        intro.classList.add('hidden');
        container.classList.remove('hidden');

        $('#search-status').textContent = statusText;

        if (entries.length === 0) {
            container.innerHTML = '<p style="color:#666;padding:1rem;">No results found.</p>';
            return;
        }

        container.innerHTML = entries.map(e => `
            <div class="result-card" data-company="${esc(e.n)}">
                <div class="result-name">${esc(e.n)}</div>
                <div class="result-meta">
                    <span class="result-count">${fmt(e.t)}</span>
                    <span class="result-timely">${e.tp != null ? e.tp + '% timely' : ''}</span>
                </div>
            </div>
        `).join('');

        container.querySelectorAll('.result-card').forEach(card => {
            card.addEventListener('click', () => showDetail(card.dataset.company));
        });

        currentView = 'results';
    }

    function showNoResults(query) {
        showResults([], `No results for "${query}"`);
    }

    function showIntro() {
        $('#results').classList.add('hidden');
        $('#results').innerHTML = '';
        $('#detail').classList.add('hidden');
        $('#intro').classList.remove('hidden');
        $('#search-status').textContent = '';
        currentView = 'intro';
    }

    // ── Detail view ──
    async function showDetail(companyName) {
        const shard = md5Shard(companyName);
        const cacheKey = 'detail_' + shard;

        let shardData = detailCache[cacheKey];
        if (!shardData) {
            try {
                const resp = await fetch(`${BASE}details/${shard}.json`);
                if (!resp.ok) { return; }
                shardData = await resp.json();
                detailCache[cacheKey] = shardData;
            } catch (e) { return; }
        }

        const d = shardData.find(e => e.name === companyName);
        if (!d) return;

        $('#results').classList.add('hidden');
        $('#intro').classList.add('hidden');
        const detail = $('#detail');
        detail.classList.remove('hidden');

        const pctClass = d.percentile >= 90 ? 'pct-high' : d.percentile >= 70 ? 'pct-mid' : 'pct-low';
        const pctLabel = d.percentile >= 90 ? 'Top 10% most complained about'
                       : d.percentile >= 70 ? 'Above average complaints'
                       : 'Below average complaints';

        let html = `
            <div class="detail-header">
                <h2>${esc(d.name)}</h2>
                <span class="percentile-badge ${pctClass}">${pctLabel} (${d.percentile}th percentile)</span>
                <div class="detail-stats">
                    <div class="detail-stat">
                        <div class="val">${fmt(d.total)}</div>
                        <div class="lbl">Complaints</div>
                    </div>
                    <div class="detail-stat">
                        <div class="val">${d.timely_pct}%</div>
                        <div class="lbl">Timely Response</div>
                    </div>
                    <div class="detail-stat">
                        <div class="val">${fmt(d.with_narrative)}</div>
                        <div class="lbl">With Consumer Story</div>
                    </div>
                    <div class="detail-stat">
                        <div class="val">${d.disputed_pct}%</div>
                        <div class="lbl">Disputed by Consumer</div>
                    </div>
                </div>
            </div>
        `;

        // Yearly trend
        if (d.yearly && Object.keys(d.yearly).length > 1) {
            html += `<div class="section"><h3>Complaint Trend</h3><div id="detail-trend"></div></div>`;
        }

        // Issues
        if (d.issues && d.issues.length) {
            html += `<div class="section"><h3>Top Issues Reported</h3>${renderBars(d.issues, d.total)}</div>`;
        }

        // Sub-issues (more specific)
        if (d.sub_issues && d.sub_issues.length) {
            html += `<div class="section"><h3>Specific Complaints</h3>${renderBars(d.sub_issues, d.total)}</div>`;
        }

        // Debt types
        if (d.debt_types && d.debt_types.length) {
            html += `<div class="section"><h3>Types of Debt</h3>${renderBars(d.debt_types, d.total)}</div>`;
        }

        // Company responses
        if (d.responses && d.responses.length) {
            html += `<div class="section"><h3>How They Responded</h3>${renderBars(d.responses, d.total)}</div>`;
        }

        // Top states
        if (d.top_states && d.top_states.length) {
            const stateItems = d.top_states.map(s => ({
                name: (STATE_NAMES[s.state] || s.state), count: s.count
            }));
            html += `<div class="section"><h3>Top States</h3>${renderBars(stateItems, d.total)}</div>`;
        }

        // Consumer narratives
        if (d.sample_narratives && d.sample_narratives.length) {
            html += `<div class="section"><h3>Consumer Stories</h3>`;
            d.sample_narratives.forEach(n => {
                html += `<div class="narrative">${esc(n.text)}
                    <div class="narrative-meta">${n.date ? n.date.slice(0, 10) : ''} · ${esc(n.issue || '')}${n.sub_product ? ' · ' + esc(n.sub_product) : ''}</div>
                </div>`;
            });
            html += '</div>';
        }

        $('#detail-content').innerHTML = html;

        // Render trend chart after DOM insert
        if (d.yearly && Object.keys(d.yearly).length > 1) {
            renderTrendChart(d.yearly, '#detail-trend');
        }

        detail.scrollIntoView({ behavior: 'smooth', block: 'start' });
        currentView = 'detail';
    }

    // ── Helpers ──
    function renderBars(items, total) {
        const maxCount = Math.max(...items.map(i => i.count));
        return items.map(item => {
            const pct = (item.count / maxCount * 100).toFixed(1);
            const ofTotal = (item.count / total * 100).toFixed(1);
            return `<div class="bar-row">
                <span class="bar-label" title="${esc(item.name)}">${esc(item.name)}</span>
                <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
                <span class="bar-value">${fmt(item.count)} (${ofTotal}%)</span>
            </div>`;
        }).join('');
    }

    function fmt(n) {
        if (n == null) return '—';
        return n.toLocaleString('en-US');
    }

    function esc(s) {
        if (!s) return '';
        const el = document.createElement('span');
        el.textContent = s;
        return el.innerHTML;
    }

    // Simple MD5-like shard key (must match Python's hashlib.md5().hexdigest()[:2])
    // We use a JS MD5 implementation
    function md5Shard(str) {
        return md5(str).slice(0, 2);
    }

    // Minimal MD5 implementation (RFC 1321)
    function md5(string) {
        function md5cycle(x, k) {
            var a = x[0], b = x[1], c = x[2], d = x[3];
            a = ff(a,b,c,d,k[0],7,-680876936);d = ff(d,a,b,c,k[1],12,-389564586);
            c = ff(c,d,a,b,k[2],17,606105819);b = ff(b,c,d,a,k[3],22,-1044525330);
            a = ff(a,b,c,d,k[4],7,-176418897);d = ff(d,a,b,c,k[5],12,1200080426);
            c = ff(c,d,a,b,k[6],17,-1473231341);b = ff(b,c,d,a,k[7],22,-45705983);
            a = ff(a,b,c,d,k[8],7,1770035416);d = ff(d,a,b,c,k[9],12,-1958414417);
            c = ff(c,d,a,b,k[10],17,-42063);b = ff(b,c,d,a,k[11],22,-1990404162);
            a = ff(a,b,c,d,k[12],7,1804603682);d = ff(d,a,b,c,k[13],12,-40341101);
            c = ff(c,d,a,b,k[14],17,-1502002290);b = ff(b,c,d,a,k[15],22,1236535329);
            a = gg(a,b,c,d,k[1],5,-165796510);d = gg(d,a,b,c,k[6],9,-1069501632);
            c = gg(c,d,a,b,k[11],14,643717713);b = gg(b,c,d,a,k[0],20,-373897302);
            a = gg(a,b,c,d,k[5],5,-701558691);d = gg(d,a,b,c,k[10],9,38016083);
            c = gg(c,d,a,b,k[15],14,-660478335);b = gg(b,c,d,a,k[4],20,-405537848);
            a = gg(a,b,c,d,k[9],5,568446438);d = gg(d,a,b,c,k[14],9,-1019803690);
            c = gg(c,d,a,b,k[3],14,-187363961);b = gg(b,c,d,a,k[8],20,1163531501);
            a = gg(a,b,c,d,k[13],5,-1444681467);d = gg(d,a,b,c,k[2],9,-51403784);
            c = gg(c,d,a,b,k[7],14,1735328473);b = gg(b,c,d,a,k[12],20,-1926607734);
            a = hh(a,b,c,d,k[5],4,-378558);d = hh(d,a,b,c,k[8],11,-2022574463);
            c = hh(c,d,a,b,k[11],16,1839030562);b = hh(b,c,d,a,k[14],23,-35309556);
            a = hh(a,b,c,d,k[1],4,-1530992060);d = hh(d,a,b,c,k[4],11,1272893353);
            c = hh(c,d,a,b,k[7],16,-155497632);b = hh(b,c,d,a,k[10],23,-1094730640);
            a = hh(a,b,c,d,k[13],4,681279174);d = hh(d,a,b,c,k[0],11,-358537222);
            c = hh(c,d,a,b,k[3],16,-722521979);b = hh(b,c,d,a,k[6],23,76029189);
            a = hh(a,b,c,d,k[9],4,-640364487);d = hh(d,a,b,c,k[12],11,-421815835);
            c = hh(c,d,a,b,k[15],16,530742520);b = hh(b,c,d,a,k[2],23,-995338651);
            a = ii(a,b,c,d,k[0],6,-198630844);d = ii(d,a,b,c,k[7],10,1126891415);
            c = ii(c,d,a,b,k[14],15,-1416354905);b = ii(b,c,d,a,k[5],21,-57434055);
            a = ii(a,b,c,d,k[12],6,1700485571);d = ii(d,a,b,c,k[3],10,-1894986606);
            c = ii(c,d,a,b,k[10],15,-1051523);b = ii(b,c,d,a,k[1],21,-2054922799);
            a = ii(a,b,c,d,k[8],6,1873313359);d = ii(d,a,b,c,k[15],10,-30611744);
            c = ii(c,d,a,b,k[6],15,-1560198380);b = ii(b,c,d,a,k[13],21,1309151649);
            a = ii(a,b,c,d,k[4],6,-145523070);d = ii(d,a,b,c,k[11],10,-1120210379);
            c = ii(c,d,a,b,k[2],15,718787259);b = ii(b,c,d,a,k[9],21,-343485551);
            x[0] = add32(a,x[0]);x[1] = add32(b,x[1]);
            x[2] = add32(c,x[2]);x[3] = add32(d,x[3]);
        }
        function cmn(q,a,b,x,s,t){a = add32(add32(a,q),add32(x,t));return add32((a<<s)|(a>>>(32-s)),b);}
        function ff(a,b,c,d,x,s,t){return cmn((b&c)|((~b)&d),a,b,x,s,t);}
        function gg(a,b,c,d,x,s,t){return cmn((b&d)|(c&(~d)),a,b,x,s,t);}
        function hh(a,b,c,d,x,s,t){return cmn(b^c^d,a,b,x,s,t);}
        function ii(a,b,c,d,x,s,t){return cmn(c^(b|(~d)),a,b,x,s,t);}
        function md5blk(s){var md5blks=[],i;for(i=0;i<64;i+=4){md5blks[i>>2]=s.charCodeAt(i)+(s.charCodeAt(i+1)<<8)+(s.charCodeAt(i+2)<<16)+(s.charCodeAt(i+3)<<24);}return md5blks;}
        function add32(a,b){return (a+b)&0xFFFFFFFF;}
        function rhex(n){var s='',j;for(j=0;j<4;j++)s+='0123456789abcdef'.charAt((n>>(j*8+4))&0x0F)+'0123456789abcdef'.charAt((n>>(j*8))&0x0F);return s;}
        function hex(x){for(var i=0;i<x.length;i++)x[i]=rhex(x[i]);return x.join('');}

        var n = string.length, state = [1732584193,-271733879,-1732584194,271733878], i;
        for (i=64;i<=n;i+=64) md5cycle(state,md5blk(string.substring(i-64,i)));
        string = string.substring(i-64);
        var tail = [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0];
        for (i=0;i<string.length;i++) tail[i>>2] |= string.charCodeAt(i)<<((i%4)<<3);
        tail[i>>2] |= 0x80<<((i%4)<<3);
        if(i>55){md5cycle(state,tail);for(i=0;i<16;i++)tail[i]=0;}
        tail[14] = n*8;
        md5cycle(state,tail);
        return hex(state);
    }

    // Start
    document.addEventListener('DOMContentLoaded', init);
})();
