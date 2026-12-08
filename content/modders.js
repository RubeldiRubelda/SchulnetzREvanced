/**
 * modders.js - Enthält alle visuellen und funktionalen Änderungen für schulnetz.lu.ch
 */

const Modders = {
    initialized: false,
    translations: [],
    observer: null,
    hideGradesActive: false,
    gradeGuessMode: false,
    warningColorMode: 'standard',
    currentSchoolId: null,
    currentCantonId: null,
    
    /**
     * Extrahiert den Handy-Login QR-Code und speichert ihn für das Addon
     * @param {Node} root - Startpunkt für die Suche
     */
    handleHandyQR: function(root = document) {
        // Erweiterte Selektoren für den QR-Code
        const qrSelectors = [
            '#qrimage_pwa_appstore img',
            '#qrimage_pwa img',
            'img.cls-page--login-qr-code',
            'img[src*="qr_img.php"]',
            'img[src*="qrcode"]'
        ];

        let qrImg = null;
        for (const selector of qrSelectors) {
            // Falls root selbst das Bild ist oder es enthält
            if (root.matches && root.matches(selector)) {
                qrImg = root;
            } else if (root.querySelector) {
                qrImg = root.querySelector(selector);
            }
            if (qrImg) break;
        }

        if (qrImg && qrImg.src) {
            // Speichere die URL im Storage
            chrome.storage.local.set({ handyQrCodeUrl: qrImg.src });
            
            // Den Container oder das Bild selbst verstecken
            const container = qrImg.closest('#qrimage_pwa_appstore') || 
                              qrImg.closest('.mdl-card') || 
                              qrImg.parentElement;
            
            if (container) {
                container.style.display = 'none';
                container.style.opacity = '0';
                container.style.pointerEvents = 'none';
            }
            qrImg.style.display = 'none';
        }
    },

    /**
     * Extrahiert die Stundenplan-Abo Links und speichert sie für das Addon
     */
    handleStundenplanAbo: function(root = document) {
        const mobileCard = root.querySelector ? root.querySelector('#sn_mobile') : (root.id === 'sn_mobile' ? root : null);
        if (!mobileCard) return;

        const emailLink = mobileCard.querySelector('a[href*="action=cal"]');
        const sperrenLink = mobileCard.querySelector('a[href*="action=sperren"]');

        const links = {
            email: emailLink ? emailLink.href : null,
            sperren: sperrenLink ? sperrenLink.href : null
        };

        if (links.email || links.sperren) {
            chrome.storage.local.set({ stundenplanLinks: links });
        }
    },

    /**
     * Spezielle Styles für die Landingpage (Delegiert an Kantons-Modder)
     */
    styleLandingPage: function(root = document) {
        if (this.currentCantonId === 'LU' && window.LU_Modder) {
            window.LU_Modder.styleLandingPage(root);
        }
        
        // Schul-spezifische Modder rufen
        if (this.currentCantonId === 'AG' && window.AG_Modder) {
            window.AG_Modder.run(root);
        }
    },

    /**
     * Ersetzt das Schulnetz-Logo durch das REvanced-Logo
     * @param {Node} root - Startpunkt für die Suche
     */
    replaceLogo: function(root = document) {
        const logoSelectors = [
            'img.cls-page--header-row--sn-logo',
            'img[src*="snlogo-192x192.png"]',
            'img[src*="snlogo"]',
            'img[src*="favicon"]'
        ];
        
        const swap = (img) => {
            const newSrc = chrome.runtime.getURL('icons/icon128.png');
            if (img.src !== newSrc) {
                img.src = newSrc;
                img.classList.add('revanced-ready');
            }
        };

        const selectorString = logoSelectors.join(',');

        if (root.nodeType === 1 && root.matches(selectorString)) {
            swap(root);
        }
        
        if (root.querySelectorAll) {
            const found = root.querySelectorAll(selectorString);
            found.forEach(swap);
        }
    },

    /**
     * Verarbeitet einen einzelnen Textknoten
     */
    processTextNode: function(node, mappings) {
        if (!node || node.nodeType !== 3 || !mappings || mappings.length === 0) return;
        
        let content = node.nodeValue;
        if (!content || content.trim() === '') return;

        let changed = false;

        mappings.forEach(m => {
            if (m.old instanceof RegExp) {
                if (m.old.test(content)) {
                    content = content.replace(m.old, m.new);
                    changed = true;
                }
            } else if (content.includes(m.old)) {
                content = content.split(m.old).join(m.new);
                changed = true;
            }
        });

        if (changed) {
            node.nodeValue = content;
        }
    },

    /**
     * Ersetzt Texte in einem DOM-Bereich
     */
    replaceTexts: function(mappings, root = document.body) {
        if (!mappings || mappings.length === 0 || !root) return;

        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null, false);
        let node;
        while (node = walker.nextNode()) {
            this.processTextNode(node, mappings);
        }
    },

    /**
     * Versteckt Noten, bis sie angeklickt werden
     */
    applyGradeHider: function(root = document) {
        // Falls weder HideGrades noch Warnfarben aktiv sind, können wir abbrechen
        if (!this.hideGradesActive && (!this.warningColorMode || this.warningColorMode === 'standard')) return;

        // Selektoren für Schulnetz Noten-Elemente
        const selectors = [
            'td.cls-noten--note-cell',
            'span.cls-noten--note',
            '.cls-page--last-grades-note',
            '.cls-noten--note',
            '.cls-noten--note-value',
            '.cls-page--table-noten-note'
        ];

        let elements = [];
        if (root.querySelectorAll) {
            elements = Array.from(root.querySelectorAll(selectors.join(',')));
            
            // Zusätzlich alle Tabellenzellen prüfen, die wie Noten aussehen
            const cells = root.querySelectorAll('td');
            cells.forEach(td => {
                const text = td.innerText.trim().replace(',', '.');
                
                // Prüfen, ob es eine Gewichtung ist (Spaltenüberschrift prüfen)
                const table = td.closest('table');
                if (table) {
                    const index = td.cellIndex;
                    const header = table.querySelectorAll('th')[index] || table.querySelector('thead tr')?.children[index];
                    if (header && (header.innerText.toLowerCase().includes('gewicht') || header.innerText.toLowerCase().includes('weight'))) {
                        return; // Gewichtung überspringen
                    }
                }

                // Erkenne Zahlen von 1.0 bis 6.0
                if (/^[1-6](\.[0-9]+)?\s*[*★]?$/.test(text)) {
                    if (!elements.includes(td)) elements.push(td);
                }
            });
        }

        elements.forEach(el => {
            const text = el.innerText.trim().replace(',', '.');
            const gradeNum = parseFloat(text);

            // Warnfarben für schlechte Noten (< 4.0)
            if (!isNaN(gradeNum) && gradeNum < 4.0 && gradeNum > 0 && this.warningColorMode && this.warningColorMode !== 'standard') {
                el.classList.remove('revanced-grade-warning-softred', 'revanced-grade-warning-alarmred', 'revanced-grade-warning-darkred');
                
                if (this.warningColorMode === 'softred') el.classList.add('revanced-grade-warning-softred');
                else if (this.warningColorMode === 'alarmred') el.classList.add('revanced-grade-warning-alarmred');
                else if (this.warningColorMode === 'darkred') el.classList.add('revanced-grade-warning-darkred');
            }

            // Falls die Note zu lang ist (z.B. 4.066666...), runden wir sie für die Optik
            if (/^[1-6]\.[0-9]{4,}$/.test(text)) {
                const rounded = parseFloat(text).toFixed(3);
                el.innerText = rounded;
                el.title = `Original: ${text}`;
            }

            if (this.hideGradesActive) {
                this.hideElementGrade(el);
            }
        });
    },

    /**
     * Hilfsfunktion zum Verstecken eines einzelnen Elements
     */
    hideElementGrade: function(el) {
        if (!el || el.classList.contains('revanced-grade-hidden') || el.classList.contains('revanced-grade-visible')) return;
        
        // Nur verstecken, wenn wirklich Text drin ist
        if (el.innerText.trim() === '') return;

        el.classList.add('revanced-grade-hidden');
        el.title = 'Klicken zum Anzeigen';
        
        const reveal = (e) => {
            e.preventDefault();
            e.stopPropagation();
            const show = () => {
                el.classList.remove('revanced-grade-hidden');
                el.classList.add('revanced-grade-visible');
                el.title = '';
                el.removeEventListener('click', reveal);
            };
            if (this.gradeGuessMode && /^[1-6](\.[0-9]+)?\s*[*★]?$/.test(el.innerText.trim().replace(',', '.'))) {
                this.openGradeGuess(el.innerText.trim(), show);
            } else {
                show();
            }
        };

        el.addEventListener('click', reveal);
    },

    /**
     * Optional grade guessing dialog. No random outcome: the grade is read from Schulnetz.
     */
openGradeGuess: function(actual, reveal) {
    if (document.querySelector('.revanced-guess-host')) return;

    const previousFocus = document.activeElement;
    const host = document.createElement('div');
    host.className = 'revanced-guess-host';
    const shadow = host.attachShadow({ mode: 'open' });

    shadow.innerHTML = `
        <style>
            :host {
                position: fixed;
                inset: 0;
                z-index: 2147483647;
                font-family: system-ui, sans-serif;
                color: #fff7e8;
            }

            *, *::before, *::after {
                box-sizing: border-box;
            }

            dialog {
                width: min(600px, calc(100vw - 20px));
                max-height: calc(100dvh - 20px);
                padding: 0;
                border: none;
                background: transparent;
                overflow: auto;
            }

            dialog::backdrop {
                background: rgba(3, 6, 16, 0.82);
                backdrop-filter: blur(8px);
            }

            .machine {
                position: relative;
                margin: 10px auto;
                padding: 14px 16px 16px;
                border-radius: 28px;
                background:
                    linear-gradient(180deg, #4c4f57 0%, #2c3138 24%, #1c2026 100%);
                border: 3px solid #8a8f98;
                box-shadow:
                    inset 0 0 0 4px #11151b,
                    inset 0 0 25px rgba(255,255,255,0.06),
                    0 25px 80px rgba(0,0,0,0.55);
            }

            .top-cap {
                width: 180px;
                height: 25px;
                margin: 0 auto -8px;
                border-radius: 999px 999px 0 0;
                background: linear-gradient(180deg, #f6d761, #b37a12);
                border: 3px solid #8a5e0c;
                border-bottom: none;
                box-shadow: 0 6px 18px rgba(255, 197, 59, 0.25);
            }

            .marquee {
                margin: 0 auto 10px;
                padding: 7px 12px 9px;
                border-radius: 18px;
                background: linear-gradient(180deg, #ffcf47, #d98a14);
                border: 4px solid #8c4300;
                box-shadow:
                    inset 0 0 0 3px rgba(255,255,255,0.18),
                    0 10px 24px rgba(0,0,0,0.35);
                text-align: center;
                position: relative;
                overflow: hidden;
            }

            .marquee::before {
                content: "";
                position: absolute;
                inset: 0;
                background:
                    radial-gradient(circle at 10% 50%, rgba(255,255,255,0.45), transparent 12%),
                    radial-gradient(circle at 90% 50%, rgba(255,255,255,0.35), transparent 12%);
                pointer-events: none;
            }

            .marquee-small {
                font-size: 13px;
                letter-spacing: 0.22em;
                font-weight: 900;
                color: #5b1200;
                text-transform: uppercase;
            }

            .marquee-title {
                font-size: clamp(23px, 4vw, 34px);
                line-height: 1.05;
                font-weight: 1000;
                letter-spacing: 0.05em;
                color: #fff0cc;
                text-shadow:
                    0 2px 0 #7a1b00,
                    0 0 12px rgba(255, 231, 168, 0.45);
                text-transform: uppercase;
                margin-top: 4px;
            }

            .screen-frame {
                position: relative;
                background: #0d1014;
                border: 4px solid #626970;
                border-radius: 16px;
                padding: 10px 12px 12px;
                box-shadow:
                    inset 0 0 0 2px #05070a,
                    inset 0 18px 30px rgba(255,255,255,0.02),
                    0 10px 24px rgba(0,0,0,0.35);
            }

            .screen-label {
                text-align: center;
                color: #9feeff;
                font-weight: 800;
                letter-spacing: 0.2em;
                font-size: 12px;
                text-transform: uppercase;
                margin-bottom: 8px;
            }

            .reels-wrap {
                position: relative;
                display: grid;
                grid-template-columns: repeat(3, 1fr);
                gap: 8px;
                align-items: stretch;
            }

            .reel-window {
                position: relative;
                height: 162px;
                overflow: hidden;
                border-radius: 12px;
                background:
                    linear-gradient(180deg, #f9f9f9, #d9d9d9 30%, #f3f3f3 60%, #d0d0d0 100%);
                border: 3px solid #444;
                box-shadow:
                    inset 0 0 14px rgba(0,0,0,0.20),
                    0 2px 8px rgba(0,0,0,0.22);
            }

            .reel {
                position: absolute;
                top: 0;
                left: 0;
                right: 0;
                will-change: transform;
            }

            .reel-item {
                height: 54px;
                display: flex;
                align-items: center;
                justify-content: center;
                font-size: clamp(18px, 3vw, 27px);
                font-weight: 1000;
                color: #c62828;
                text-shadow: 0 1px 0 #fff;
                border-bottom: 1px solid rgba(0,0,0,0.08);
                user-select: none;
            }

            .reel-item.star {
                color: #8e24aa;
            }

            .center-line {
                pointer-events: none;
                position: absolute;
                left: 8px;
                right: 8px;
                top: 54px;
                height: 54px;
                border-top: 3px solid #e53935;
                border-bottom: 3px solid #e53935;
                box-shadow: 0 0 12px rgba(229,57,53,0.35);
                border-radius: 6px;
            }

            .controls {
                display: grid;
                grid-template-columns: 1fr auto;
                gap: 18px;
                align-items: end;
                margin-top: 10px;
            }

            .guess-box {
                background: linear-gradient(180deg, #1a1f27, #10151b);
                border: 2px solid #616872;
                border-radius: 14px;
                padding: 10px;
                box-shadow: inset 0 0 0 1px rgba(255,255,255,0.03);
            }

            .guess-box label {
                display: block;
                font-weight: 800;
                font-size: 15px;
                margin-bottom: 8px;
                color: #f6efe0;
            }

            .guess-box input {
                width: 120px;
                padding: 12px 10px;
                border-radius: 10px;
                border: 2px solid #7d8690;
                background: #090c10;
                color: #fff6df;
                font-size: 26px;
                font-weight: 900;
                text-align: center;
                font-variant-numeric: tabular-nums;
            }

            .lever-area {
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 10px;
                min-width: 120px;
            }

            .lever-label {
                font-size: 12px;
                letter-spacing: 0.18em;
                text-transform: uppercase;
                color: #ffdf87;
                font-weight: 900;
                text-align: center;
            }

            .lever {
                width: 22px;
                height: 80px;
                position: relative;
                cursor: pointer;
                border: none;
                background: transparent;
                padding: 0;
            }

            .lever-stick {
                position: absolute;
                left: 9px;
                top: 18px;
                width: 5px;
                height: 50px;
                border-radius: 999px;
                background: linear-gradient(180deg, #d7d7d7, #7f7f7f);
                transform-origin: top center;
                transition: transform 0.28s ease;
                box-shadow: 0 0 4px rgba(255,255,255,0.28);
            }

            .lever-ball {
                position: absolute;
                top: 0;
                left: 0;
                width: 22px;
                height: 22px;
                border-radius: 50%;
                background: radial-gradient(circle at 30% 30%, #ff8b8b, #d10000 65%, #7d0000 100%);
                box-shadow: 0 0 12px rgba(255,0,0,0.35);
            }

            .lever-base {
                position: absolute;
                bottom: 0;
                left: 2px;
                width: 18px;
                height: 18px;
                border-radius: 50%;
                background: linear-gradient(180deg, #999, #4d4d4d);
            }

            .lever.pulled .lever-stick {
                transform: rotate(24deg);
            }

            .action-row {
                margin-top: 9px;
                display: grid;
                grid-template-columns: 1fr auto;
                gap: 14px;
                align-items: center;
            }

            .spin-btn {
                border: 0;
                border-radius: 14px;
                padding: 9px 14px;
                font-size: 15px;
                font-weight: 1000;
                cursor: pointer;
                color: #3d1200;
                background: linear-gradient(180deg, #ffd76a, #ffb21f);
                box-shadow:
                    inset 0 1px 0 rgba(255,255,255,0.4),
                    0 6px 0 #a45b00;
            }

            .spin-btn:active {
                transform: translateY(4px);
                box-shadow: 0 2px 0 #a45b00;
            }

            .spin-btn[disabled] {
                opacity: 0.55;
                cursor: not-allowed;
            }

            .close-btn {
                border: 2px solid #6e7680;
                border-radius: 14px;
                padding: 9px 13px;
                background: linear-gradient(180deg, #303742, #1b2128);
                color: #f0f3f7;
                font-size: 16px;
                font-weight: 800;
                cursor: pointer;
            }

            .result-board {
                margin-top: 18px;
                padding: 14px;
                border-radius: 14px;
                background: linear-gradient(180deg, #10151a, #070a0f);
                border: 2px solid #4f5862;
                display: none;
            }

            .result-board.show {
                display: block;
            }

            .result-top {
                text-align: center;
                font-size: 18px;
                font-weight: 1000;
                margin-bottom: 6px;
                color: #ffe08c;
                text-transform: uppercase;
                letter-spacing: 0.05em;
            }

            .result-grid {
                display: grid;
                grid-template-columns: repeat(3, 1fr);
                gap: 10px;
            }

            .result-card {
                background: #141a21;
                border: 1px solid #4f5760;
                border-radius: 12px;
                padding: 12px 10px;
                text-align: center;
            }

            .result-card small {
                display: block;
                color: #b7c1cc;
                margin-bottom: 6px;
                font-size: 12px;
                text-transform: uppercase;
                letter-spacing: 0.08em;
            }

            .result-card strong {
                display: block;
                font-size: 19px;
                font-weight: 1000;
                color: #fff4cf;
            }

            .jackpot {
                color: #7dffb1 !important;
                text-shadow: 0 0 12px rgba(125,255,177,0.25);
            }

            .footer-label {
                margin-top: 7px;
                text-align: center;
                color: #b7bec9;
                font-size: 12px;
                letter-spacing: 0.16em;
                text-transform: uppercase;
            }

            @media (max-width: 640px) {
                .controls {
                    grid-template-columns: 1fr;
                }

                .lever-area {
                    flex-direction: row;
                    justify-content: center;
                    min-width: 0;
                }

                .reel-window {
                    height: 144px;
                }

                .reel-item {
                    height: 48px;
                    font-size: 28px;
                }

                .center-line {
                    top: 48px;
                    height: 48px;
                }

                .result-grid {
                    grid-template-columns: 1fr;
                }
            }


            @media (max-height: 760px) {
                .machine { padding: 10px 12px; }
                .top-cap { display:none; }
                .marquee { margin-bottom: 7px; padding: 5px 10px; }
                .marquee-title { font-size: 24px; }
                .screen-frame { padding: 8px; }
                .reel-window { height: 126px; }
                .reel-item { height: 42px; font-size: 20px; }
                .center-line { top:42px; height:42px; }
                .controls { margin-top:7px; }
                .guess-box { padding:6px; }
                .guess-box input { padding:5px; font-size:19px; margin-bottom:0; }
                .lever { height:60px; }
                .lever-stick { height:32px; }
                .result-board { margin-top:7px; padding:8px; }
                .result-card { padding:5px; }
                .result-card strong { font-size:17px; }
            }
            @media (prefers-reduced-motion: reduce) {
                .lever-stick {
                    transition: none !important;
                }
            }
        </style>

        <dialog aria-labelledby="slot-title">
            <div class="top-cap" aria-hidden="true"></div>
            <div class="machine">
                <section class="marquee">
                    <div class="marquee-small">Schulnetz ReVanced</div>
                    <div class="marquee-title" id="slot-title">Grade Slots</div>
                </section>

                <section class="screen-frame">
                    <div class="screen-label">Zieh den Hebel für die Wahrheit</div>

                    <div class="reels-wrap">
                        <div class="reel-window"><div class="reel" data-reel="0"></div></div>
                        <div class="reel-window"><div class="reel" data-reel="1"></div></div>
                        <div class="reel-window"><div class="reel" data-reel="2"></div></div>
                        <div class="center-line" aria-hidden="true"></div>
                    </div>

                    <div class="controls">
                        <div class="guess-box">
                            <label for="gradeGuessInput">Deine Schätzung</label>
                            <input id="gradeGuessInput" type="number" min="1" max="6" step="0.01" value="5.0" required />
                        </div>

                        <div class="lever-area">
                            <div class="lever-label">Hebel</div>
                            <button class="lever" type="button" aria-label="Hebel ziehen">
                                <span class="lever-ball"></span>
                                <span class="lever-stick"></span>
                                <span class="lever-base"></span>
                            </button>
                        </div>
                    </div>

                    <div class="action-row">
                        <button class="spin-btn" type="button">Hebel ziehen</button>
                        <button class="close-btn" type="button">Schliessen</button>
                    </div>

                    <div class="result-board" aria-live="polite">
                        <div class="result-top">Resultat</div>
                        <div class="result-grid">
                            <div class="result-card">
                                <small>Schätzung</small>
                                <strong class="guess-out">-</strong>
                            </div>
                            <div class="result-card">
                                <small>Echte Note</small>
                                <strong class="actual-out">-</strong>
                            </div>
                            <div class="result-card">
                                <small>Abweichung</small>
                                <strong class="delta-out">-</strong>
                            </div>
                        </div>
                        <div class="footer-label outcome-label">Viel Glück</div>
                    </div>
                </section>
            </div>
        </dialog>
    `;

    const dialog = shadow.querySelector('dialog');
    const lever = shadow.querySelector('.lever');
    const spinBtn = shadow.querySelector('.spin-btn');
    const closeBtn = shadow.querySelector('.close-btn');
    const resultBoard = shadow.querySelector('.result-board');
    const outcomeLabel = shadow.querySelector('.outcome-label');
    const guessInput = shadow.querySelector('#gradeGuessInput');
    const reels = Array.from(shadow.querySelectorAll('.reel'));

    const ITEM_HEIGHT = window.innerHeight <= 760 ? 42 : (window.innerWidth <= 640 ? 48 : 54);

    const normalize = (value) => value.trim().replace(',', '.');
    const formatGrade = text => text.replace(/\d+(?:[.,]\d+)?/, value => String(Number(value.replace(',', '.'))));
    const actualText = formatGrade(actual.trim());
    const normalizedActual = normalize(actualText);
    const realValue = parseFloat(normalizedActual);

    const stripStar = (text) => text.replace(/\s*[*★]\s*$/, '');
    const candidates = [
        "1.0", "1.5", "2.0", "2.5", "3.0", "3.5",
        "4.0", "4.5", "5.0", "5.5", "6.0",
        "4.0*", "4.5*", "5.0*", "5.5*", "6.0*"
    ];

    const centerTarget = 1;

    function makeReelMarkup(targetText, repeats = 10) {
        const sequence = [];
        for (let i = 0; i < repeats; i++) {
            sequence.push(...candidates);
        }

        const cleanTarget = actualText;
        const fallback = stripStar(cleanTarget);

        const chosen = candidates.includes(cleanTarget)
            ? cleanTarget
            : (candidates.includes(fallback) ? fallback : cleanTarget);

        const insertIndex = sequence.length - candidates.length + centerTarget;
        sequence[insertIndex] = chosen;

        return {
            items: sequence,
            targetIndex: insertIndex
        };
    }

    function reelItemClass(text) {
        return /[*★]/.test(text) ? 'reel-item star' : 'reel-item';
    }

    const reelData = reels.map((reel, index) => {
        const data = makeReelMarkup(actualText, 11 + index);
        reel.innerHTML = data.items.map(item =>
            `<div class="${reelItemClass(item)}">${item}</div>`
        ).join('');
        reel.style.transform = 'translateY(0px)';
        return data;
    });

    let spinning = false;
    let revealed = false;

    function setBusy(isBusy) {
        spinning = isBusy;
        spinBtn.disabled = isBusy;
        guessInput.disabled = isBusy;
        lever.disabled = isBusy;
    }

    function animateReelStop(reelEl, targetIndex, duration, delay = 0) {
        return new Promise(resolve => {
            // The display has three visible rows: center the destination in row 2.
            const offset = -((targetIndex - 1) * ITEM_HEIGHT);
            reelEl.style.transition = `transform ${duration}ms cubic-bezier(.12,.78,.18,1) ${delay}ms`;
            requestAnimationFrame(() => {
                reelEl.style.transform = `translateY(${offset}px)`;
            });
            const total = duration + delay + 30;
            setTimeout(resolve, total);
        });
    }

    async function startSpin() {
        if (spinning || revealed) return;
        if (!guessInput.reportValidity()) return;

        setBusy(true);
        resultBoard.classList.remove('show');
        outcomeLabel.classList.remove('jackpot');
        lever.classList.add('pulled');

        setTimeout(() => lever.classList.remove('pulled'), 450);

        // kleiner visueller Reset
        reels.forEach((reel, i) => {
            reel.style.transition = 'none';
            reel.style.transform = `translateY(-${(8 + i) * ITEM_HEIGHT}px)`;
        });

        await new Promise(r => setTimeout(r, 60));

        await Promise.all([
            animateReelStop(reels[0], reelData[0].targetIndex, 1300, 0),
            animateReelStop(reels[1], reelData[1].targetIndex, 1750, 90),
            animateReelStop(reels[2], reelData[2].targetIndex, 2200, 180)
        ]);

        revealed = true;
        reveal();

        const guess = Number(guessInput.value);
        const delta = Math.abs(guess - realValue);
        const exact = delta < 0.001;

        shadow.querySelector('.guess-out').textContent = formatGrade(String(guess));
        shadow.querySelector('.actual-out').textContent = actualText;
        shadow.querySelector('.delta-out').textContent = formatGrade(delta.toFixed(2));

        outcomeLabel.textContent = exact
            ? 'JACKPOT — exakte Schätzung!'
            : (delta <= 0.25 ? 'Knapp daneben!' : 'Die Wahrheit tut weh');
        if (exact) outcomeLabel.classList.add('jackpot');

        resultBoard.classList.add('show');
        setBusy(false);
        closeBtn.focus();
    }

    spinBtn.addEventListener('click', startSpin);
    lever.addEventListener('click', startSpin);

    closeBtn.addEventListener('click', () => dialog.close());

    dialog.addEventListener('close', () => {
        host.remove();
        previousFocus?.focus();
    }, { once: true });

    document.body.append(host);
    dialog.showModal();
},

    /**
     * Aktiviert den Darkmode auf der Webseite
     */
    applyDarkMode: function(theme) {
        const isDark = theme === 'dark' || (theme === 'devicestandard' && window.matchMedia('(prefers-color-scheme: dark)').matches);
        
        if (isDark) {
            document.documentElement.classList.add('revanced-dark');
        } else {
            document.documentElement.classList.remove('revanced-dark');
        }
    },

    /**
     * Wendet die Akzentfarbe an
     */
    applyAccentColor: function(color) {
        if (!color) return;
        
        // CSS Variable im :root setzen
        document.documentElement.style.setProperty('--accent', color);
        
        // Hover-Farbe berechnen (etwas heller)
        // Einfache Methode für Hex-Farben
        if (color.startsWith('#')) {
            const r = parseInt(color.slice(1, 3), 16);
            const g = parseInt(color.slice(3, 5), 16);
            const b = parseInt(color.slice(5, 7), 16);
            const hoverColor = `rgba(${r}, ${g}, ${b}, 0.8)`;
            document.documentElement.style.setProperty('--accent-hover', hoverColor);
        }
    },

    /**
     * Ändert das Favicon der Seite
     */
    faviconChange: function() {
        const iconUrl = chrome.runtime.getURL('icons/icon128.png');
        const links = document.querySelectorAll("link[rel*='icon']");
        
        if (links.length > 0) {
            links.forEach(link => link.href = iconUrl);
        } else {
            const link = document.createElement('link');
            link.rel = 'icon';
            link.href = iconUrl;
            document.head.appendChild(link);
        }
    },

    /**
     * Startet den Beobachter für dynamische Änderungen
     */
    initObserver: function() {
        if (this.observer) return;

        this.observer = new MutationObserver((mutations) => {
            for (const mutation of mutations) {
                if (mutation.type === 'childList') {
                    mutation.addedNodes.forEach(node => {
                        if (node.nodeType === 1) { // Element
                            this.replaceLogo(node);
                            this.replaceTexts(this.translations, node);
                            this.applyGradeHider(node);
                            this.handleHandyQR(node);
                            this.handleStundenplanAbo(node);
                            this.styleLandingPage();
                            this.cleanupStartPage();
                            this.styleSettingsPage();
                            this.removeWhiteBackgrounds();
                        } else if (node.nodeType === 3) { // Text
                            this.processTextNode(node, this.translations);
                        }
                    });
                } else if (mutation.type === 'characterData') {
                    this.processTextNode(mutation.target, this.translations);
                    this.styleLandingPage();
                    this.styleSettingsPage();
                }
            }
        });

        this.observer.observe(document.documentElement, {
            childList: true,
            subtree: true,
            characterData: true
        });
    },

    /**
     * Räumt die Startseite auf (entfernt leere Platzhalter und zieht Container hoch)
     */
    cleanupStartPage: function() {
        if (!document.querySelector('#startMenu')) return;
        
        // Entferne leere mdl-cell--12-col Spacer
        document.querySelectorAll('#startMenu .mdl-cell--12-col').forEach(spacer => {
            if (spacer.children.length === 0 || (spacer.innerHTML.trim() === '' && !spacer.innerText.trim())) {
                spacer.style.display = 'none';
            }
        });
        
        // Suche nach leeren mdl-grid oder mdl-cell
        document.querySelectorAll('#startMenu .mdl-cell').forEach(cell => {
             // Wenn die Zelle nur Textknoten mit Whitespace hat oder komplett leer ist
             if (cell.innerHTML.trim() === '' && cell.childNodes.length > 0) {
                 cell.style.display = 'none';
             }
        });

        // Die Startseite ist ein mdl-grid.
        const grid = document.querySelector('#startMenu.mdl-grid');
        if (grid) {
            grid.style.display = 'flex';
            grid.style.flexWrap = 'wrap';
            grid.style.alignContent = 'flex-start';
            grid.style.padding = '10px';
        }
    },

    /**
     * Hauptfunktion: Lädt Einstellungen und führt Modifizierungen aus
     */
    runAll: function(schoolId = 'bbzw', cantonId = 'LU') {
        if (this.initialized) return;
        
        this.currentSchoolId = schoolId;
        this.currentCantonId = cantonId;

        chrome.storage.local.get(['revancedEnabled', 'theme', 'languageMode', 'hideGrades', 'gradeGuessMode', 'accentColor', 'warningColorMode'], (result) => {
            if (result.revancedEnabled === false) return;

            this.applyDarkMode(result.theme || 'devicestandard');
            this.applyAccentColor(result.accentColor || '#bb86fc');
            this.faviconChange();
            this.gradeGuessMode = result.gradeGuessMode === true;
            this.hideGradesActive = result.hideGrades || this.gradeGuessMode;
            this.warningColorMode = result.warningColorMode || 'standard';

            // Übersetzungen laden
            let rawTranslations = [];
            const langMode = result.languageMode || 'du';
            if (langMode === 'du' && window.REvanced_Translations_Du) {
                rawTranslations = window.REvanced_Translations_Du;
            } else if (langMode === 'sie' && window.REvanced_Translations_Sie) {
                rawTranslations = window.REvanced_Translations_Sie;
            }

            // Mappings nach Länge sortieren (längere zuerst), um Kollisionen zu vermeiden
            this.translations = [...rawTranslations].sort((a, b) => {
                const lenA = (typeof a.old === 'string') ? a.old.length : (a.old.source ? a.old.source.length : 0);
                const lenB = (typeof b.old === 'string') ? b.old.length : (b.old.source ? b.old.source.length : 0);
                return lenB - lenA;
            });

            this.replaceLogo();
            
            const scan = () => {
                if (document.body) {
                    this.replaceTexts(this.translations, document.body);
                    this.applyGradeHider(document.body);
                    this.handleHandyQR(document.body);
                    this.handleStundenplanAbo(document.body);
                    this.styleLandingPage();
                    this.cleanupStartPage();
                    this.initObserver();
                    this.styleSettingsPage();
                } else {
                    setTimeout(scan, 10);
                }
            };
            scan();
            this.initialized = true;
        });
    },

    /**
     * Spezielle Styles für die "Mein schulNetz" / "Mein REvanced" Seite
     */
    styleSettingsPage: function() {
        if (!document.querySelector('.cls-form') || !document.getElementById('frm-header-line')) return;

        // NUR im Dark Mode die speziellen Styles anwenden
        const isDarkMode = document.documentElement.classList.contains('revanced-dark');

        // Header verschönern (nur im Dark Mode)
        const header = document.getElementById('frm-header-line');
        if (header && !header.classList.contains('styles-applied') && isDarkMode) {
            header.classList.add('styles-applied');
            
            // Icon vor den Titel setzen (optional)
            const title = header.querySelector('h3');
            if (title && !title.querySelector('i')) {
                const icon = document.createElement('i');
                icon.className = 'fas fa-user-gear';
                icon.style.marginRight = '12px';
                icon.style.color = 'var(--accent)';
                title.prepend(icon);
            }
        }

        // Formgroups optimieren (nur im Dark Mode)
        if (isDarkMode) {
            const cards = document.querySelectorAll('.mdl-card--cls-form');
            cards.forEach(card => {
                // Dropdown-Button (Chevron) Styling fix
                const toggleBtn = card.querySelector('span[onclick*="toggleFormGroup"]');
                if (toggleBtn) {
                    toggleBtn.style.cursor = 'pointer';
                    toggleBtn.style.display = 'flex';
                    toggleBtn.style.alignItems = 'center';
                    toggleBtn.style.justifyContent = 'space-between';
                    toggleBtn.style.width = '100%';
                }
            });
        }

        // WICHTIG: Alle weißen Hintergründe entfernen (nur im Dark Mode)
        this.removeWhiteBackgrounds();
    },

    /**
     * Entfernt alle weißen Hintergründe von Elementen - NUR im Dark Mode!
     */
    removeWhiteBackgrounds: function() {
        const isDarkMode = document.documentElement.classList.contains('revanced-dark');
        
        // Wenn Light Mode: Inline-Styles entfernen (Reset)
        if (!isDarkMode) {
            // Alle Elemente mit gesetzten Inline-Styles zurücksetzen
            document.querySelectorAll('.cls-field-infos').forEach(el => {
                el.style.removeProperty('background-color');
                el.style.removeProperty('color');
            });
            document.querySelectorAll('div[style*="overflow"]').forEach(el => {
                // Nur die von uns gesetzten Properties entfernen
                el.style.removeProperty('border-radius');
            });
            document.querySelectorAll('.cls-field-infos label, div[style*="overflow"] label').forEach(el => {
                el.style.removeProperty('color');
                el.style.removeProperty('background-color');
            });
            const buttonsContainer = document.getElementById('buttons-container');
            if (buttonsContainer) {
                buttonsContainer.style.removeProperty('background-color');
            }
            return;
        }

        // Dark Mode: Styles anwenden

        // Alle Elemente mit cls-field-infos (Checkbox-Listen)
        document.querySelectorAll('.cls-field-infos').forEach(el => {
            el.style.backgroundColor = '#121212';
            el.style.color = '#e0e0e0';
        });

        // Alle overflow:auto divs (Listboxen)
        document.querySelectorAll('div[style*="overflow"]').forEach(el => {
            if (el.style.overflow === 'auto' || el.style.overflowY === 'auto') {
                el.style.backgroundColor = '#121212';
                el.style.color = '#e0e0e0';
                el.style.border = '1px solid #333';
                el.style.borderRadius = '8px';
            }
        });

        // Alle Labels in diesen Bereichen
        document.querySelectorAll('.cls-field-infos label, div[style*="overflow"] label').forEach(el => {
            el.style.color = '#e0e0e0';
            el.style.backgroundColor = 'transparent';
        });

        // Buttons-Container
        const buttonsContainer = document.getElementById('buttons-container');
        if (buttonsContainer) {
            buttonsContainer.style.backgroundColor = '#1e1e1e';
        }

        // Global container und alle children
        const globalContainer = document.getElementById('global-container');
        if (globalContainer) {
            // Alle main-Elemente darin
            globalContainer.querySelectorAll('main').forEach(main => {
                main.style.backgroundColor = '#121212';
            });
            
            // Alle divs die direct children sind
            globalContainer.querySelectorAll(':scope > main > div, :scope > main > main').forEach(el => {
                el.style.backgroundColor = '#121212';
            });
        }

        // nav-drawer und seine Kinder
        const navDrawer = document.getElementById('nav-drawer');
        if (navDrawer) {
            navDrawer.style.backgroundColor = '#121212';
            navDrawer.querySelectorAll('main, :scope > div').forEach(el => {
                el.style.backgroundColor = '#121212';
            });
        }

        // Alle br-Elemente nach dem Formular entfernen
        document.querySelectorAll('.cls-form ~ br, form ~ br, #cls-form ~ br').forEach(br => {
            br.style.display = 'none';
        });

        // Sticky Header Fix - Position zurücksetzen
        const stickyHeader = document.querySelector('.cls-form--header-line');
        if (stickyHeader) {
            stickyHeader.style.position = 'relative';
            stickyHeader.style.zIndex = '1';
        }
    }
};

// window.Modders = Modders wird im Content Script genutzt
window.Modders = Modders;
