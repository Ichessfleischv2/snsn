// ==UserScript==
// @name         Quizizz Bypass
// @version      34.0
// @description  Resolve questões do Quizizz com correção de bug no controle de timeout.
// @author       mzzvxm
// @icon         https://tse1.mm.bing.net/th/id/OIP.Ydweh29BuHk_PGD4dGJXbAHaHa?rs=1&pid=ImgDetMain&o=7&rm=3
// @match        *://*/*
// @grant        none
// ==/UserScript==

(function() {
    'use strict';

    // -----------------------------------------------------------------------------------
    // IMPORTANTE: LISTA DE CHAVES DE API
    // -----------------------------------------------------------------------------------
    const GEMINI_API_KEYS = [
        "CHAVE1",   // Chave 1
        "CHAVE2",  // Chave 2
        "CHAVE3"  // Chave 3
    ];
    let currentApiKeyIndex = 0;
    let lastAiResponse = '';
    // -----------------------------------------------------------------------------------

    function waitForElement(selector, all = false, timeout = 5000) {
        return new Promise((resolve, reject) => {
            const startTime = Date.now();
            const interval = setInterval(() => {
                const elements = all ? document.querySelectorAll(selector) : document.querySelector(selector);
                if ((all && elements.length > 0) || (!all && elements)) {
                    clearInterval(interval);
                    resolve(elements);
                } else if (Date.now() - startTime > timeout) {
                    clearInterval(interval);
                    reject(new Error(`Elemento(s) "${selector}" não encontrado(s) após ${timeout / 1000} segundos.`));
                }
            }, 100);
        });
    }

    async function extrairDadosDaQuestao() {
        try {
            const questionTextElement = document.querySelector('#questionText .question-text-color');
            const questionText = questionTextElement ? questionTextElement.innerText.trim().replace(/\s+/g, ' ') : "Não foi possível encontrar o texto da pergunta.";
            const questionImageElement = document.querySelector('img[data-testid="question-container-image"]');
            const questionImageUrl = questionImageElement ? questionImageElement.src : null;
            const extractText = (el) => {
                const mathElement = el.querySelector('annotation[encoding="application/x-tex"]');
                return mathElement ? mathElement.textContent.trim() : el.querySelector('#optionText')?.innerText.trim() || '';
            };

            const dropdownButtons = document.querySelectorAll('button.options-dropdown');
            if (dropdownButtons.length > 1) {
                console.log("Tipo Múltiplos Dropdowns detectado.");
                const dropdowns = [];
                let questionTextWithPlaceholders = questionTextElement.innerHTML;

                dropdownButtons.forEach((btn, i) => {
                    const placeholder = ` [RESPOSTA ${i + 1}] `;
                    const wrapper = btn.closest('.dropdown-wrapper');
                    if (wrapper) {
                         questionTextWithPlaceholders = questionTextWithPlaceholders.replace(wrapper.outerHTML, placeholder);
                    }
                });

                const tempDiv = document.createElement('div');
                tempDiv.innerHTML = questionTextWithPlaceholders;
                const cleanQuestionText = tempDiv.innerText.replace(/\s+/g, ' ');

                for (let i = 0; i < dropdownButtons.length; i++) {
                    const btn = dropdownButtons[i];
                    btn.click();
                    try {
                        const optionElements = await waitForElement('.v-popper__popper--shown button.dropdown-option', true, 2000);
                        const options = Array.from(optionElements).map(el => el.innerText.trim());
                        dropdowns.push({ button: btn, options: options, placeholder: `[RESPOSTA ${i + 1}]` });
                    } catch (e) {
                        console.error(`Não foi possível ler as opções do dropdown #${i+1}.`);
                        document.body.click();
                        await new Promise(r => setTimeout(r, 200));
                        continue;
                    }
                    document.body.click();
                    await new Promise(r => setTimeout(r, 200));
                }

                return { questionText: cleanQuestionText, questionImageUrl, questionType: 'multi_dropdown', dropdowns };
            }

            if (dropdownButtons.length === 1) {
                return { questionText, questionImageUrl, questionType: 'dropdown', dropdownButton: dropdownButtons[0] };
            }

            const equationEditor = document.querySelector('div[data-cy="equation-editor"]');
            if (equationEditor) {
                return { questionText, questionImageUrl, questionType: 'equation' };
            }
            const droppableBlanks = document.querySelectorAll('button.droppable-blank');
            const dragOptions = document.querySelectorAll('.drag-option');
            if (droppableBlanks.length > 1 && dragOptions.length > 0) {
                const questionContainer = document.querySelector('.drag-drop-text > div');
                const dropZones = [];
                if (questionContainer) {
                    const children = Array.from(questionContainer.children);
                    for (let i = 0; i < children.length; i++) {
                        const blankButton = children[i].querySelector('button.droppable-blank');
                        if (blankButton) {
                            const precedingSpan = children[i - 1];
                            if (precedingSpan && precedingSpan.tagName === 'SPAN') {
                                let promptText = precedingSpan.innerText.trim().replace(/:\s*$/, '').replace(/\s+/g, ' ');
                                dropZones.push({ prompt: promptText, blankElement: blankButton });
                            }
                        }
                    }
                }
                const draggableOptions = Array.from(dragOptions).map(el => ({ text: el.innerText.trim(), element: el }));
                return { questionText: questionContainer.innerText.trim(), questionImageUrl, questionType: 'multi_drag_into_blank', draggableOptions, dropZones };
            }
            if (droppableBlanks.length === 1 && dragOptions.length > 0) {
                const draggableOptions = Array.from(dragOptions).map(el => ({ text: el.querySelector('.dnd-option-text')?.innerText.trim() || '', element: el }));
                return { questionText, questionImageUrl, questionType: 'drag_into_blank', draggableOptions, dropZone: { element: droppableBlanks[0] } };
            }
            const matchContainer = document.querySelector('.match-order-options-container');
            if (matchContainer) {
                const draggableItems = Array.from(matchContainer.querySelectorAll('.match-order-option.is-option-tile')).map(el => ({ text: extractText(el), element: el }));
                const dropZones = Array.from(matchContainer.querySelectorAll('.match-order-option.is-drop-tile')).map(el => ({ text: extractText(el), element: el }));
                if (draggableItems.length > 0 && dropZones.length > 0) {
                    const questionType = questionText.toLowerCase().includes('reorder') ? 'reorder' : 'match_order';
                    return { questionText, questionImageUrl, questionType, draggableItems, dropZones };
                }
            }
            const openEndedTextarea = document.querySelector('textarea[data-cy="open-ended-textarea"]');
            if (openEndedTextarea) {
                return { questionText, questionImageUrl, questionType: 'open_ended', answerElement: openEndedTextarea };
            }
            const optionElements = document.querySelectorAll('.option.is-selectable');
            if (optionElements.length > 0) {
                const isMultipleChoice = Array.from(optionElements).some(el => el.classList.contains('is-msq'));
                const options = Array.from(optionElements).map(el => ({ text: extractText(el), element: el }));
                return { questionText, questionImageUrl, questionType: isMultipleChoice ? 'multiple_choice' : 'single_choice', options };
            }
            console.error("Tipo de questão não reconhecido.");
            return null;
        } catch (error) {
            console.error("Erro ao extrair dados da questão:", error);
            return null;
        }
    }

    async function obterRespostaDaIA(quizData) {
        lastAiResponse = '';
        const viewResponseBtn = document.getElementById('view-raw-response-btn');
        if (viewResponseBtn) viewResponseBtn.style.display = 'none';
        for (let i = 0; i < GEMINI_API_KEYS.length; i++) {
            const currentKey = GEMINI_API_KEYS[currentApiKeyIndex];
            if (!currentKey || currentKey.includes("SUA_") || currentKey.length < 30) {
                console.warn(`Chave de API #${currentApiKeyIndex + 1} parece ser um placeholder. Pulando...`);
                currentApiKeyIndex = (currentApiKeyIndex + 1) % GEMINI_API_KEYS.length;
                continue;
            }
            const API_URL = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${currentKey}`;
            let promptDeInstrucao = "", formattedOptions = "";
            switch (quizData.questionType) {
                case 'multi_dropdown':
                    promptDeInstrucao = `Esta é uma questão com múltiplas lacunas para preencher com opções de menus dropdown. Para cada placeholder '[RESPOSTA X]', determine a resposta correta a partir das opções disponíveis para aquele dropdown. Responda com cada resposta em uma nova linha, no formato '[RESPOSTA X]: Resposta Correta'.`;
                    let allOptionsText = '';
                    quizData.dropdowns.forEach((dd, index) => {
                        allOptionsText += `Opções para ${dd.placeholder}: ${dd.options.join(', ')}\n`;
                    });
                    formattedOptions = allOptionsText;
                    break;
                 case 'multi_drag_into_blank': promptDeInstrucao = `Esta é uma questão de combinar múltiplas sentenças com suas expressões corretas. Responda com os pares no formato EXATO: 'Sentença da pergunta -> Expressão da opção', com cada par em uma nova linha.`; const prompts = quizData.dropZones.map(item => `- "${item.prompt}"`).join('\n'); const options = quizData.draggableOptions.map(item => `- "${item.text}"`).join('\n'); formattedOptions = `Sentenças:\n${prompts}\n\nExpressões (Opções):\n${options}`; break;
                case 'equation': promptDeInstrucao = `Resolva a seguinte equação ou inequação. Forneça apenas a expressão final simplificada (ex: x = 5, ou y > 3).`; formattedOptions = `EQUAÇÃO: "${quizData.questionText}"`; break;
                case 'dropdown': case 'single_choice': promptDeInstrucao = `Responda APENAS com o texto exato da ÚNICA alternativa correta.`; formattedOptions = "OPÇÕES:\n" + quizData.options.map(opt => `- "${opt.text}"`).join('\n'); break;
                case 'reorder': promptDeInstrucao = `A tarefa é: "${quizData.questionText}". Forneça a ordem correta listando os textos dos itens, um por linha, do primeiro ao último.`; formattedOptions = "Itens para ordenar:\n" + quizData.draggableItems.map(item => `- "${item.text}"`).join('\n'); break;
                case 'drag_into_blank': promptDeInstrucao = `Responda APENAS com o texto da ÚNICA opção correta que preenche a lacuna.`; formattedOptions = "Opções para arrastar:\n" + quizData.draggableOptions.map(item => `- "${item.text}"`).join('\n'); break;
                case 'match_order': promptDeInstrucao = `Responda com os pares no formato EXATO: 'Texto do Local para Soltar -> Texto do Item para Arrastar', com cada par em uma nova linha.`; const draggables = quizData.draggableItems.map(item => `- "${item.text}"`).join('\n'); const droppables = quizData.dropZones.map(item => `- "${item.text}"`).join('\n'); formattedOptions = `Itens para Arrastar:\n${draggables}\n\nLocais para Soltar:\n${droppables}`; break;
                case 'open_ended': promptDeInstrucao = `Responda APENAS com a palavra ou frase curta que preenche a lacuna.`; break;
                case 'multiple_choice': promptDeInstrucao = `Responda APENAS com os textos exatos de TODAS as alternativas corretas, separando cada uma em uma NOVA LINHA.`; formattedOptions = "OPÇÕES:\n" + quizData.options.map(opt => `- "${opt.text}"`).join('\n'); break;
            }
            const textPrompt = `${promptDeInstrucao}\n\n---\nPERGUNTA: "${quizData.questionText}"\n---\n${formattedOptions}`;
            let promptParts = [{ text: textPrompt }];
            if (quizData.questionImageUrl) {
                const base64Image = await imageUrlToBase64(quizData.questionImageUrl);
                if (base64Image) {
                    const [header, data] = base64Image.split(',');
                    let mimeType = header.match(/:(.*?);/)[1];
                    const supportedMimeTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
                    if (!supportedMimeTypes.includes(mimeType)) mimeType = 'image/jpeg';
                    promptParts.push({ inline_data: { mime_type: mimeType, data: data } });
                }
            }
            try {
                const response = await fetchWithTimeout(API_URL, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ contents: [{ parts: promptParts }] })
                });
                if (response.ok) {
                    const data = await response.json();
                    const aiResponseText = data.candidates[0].content.parts[0].text;
                    console.log(`Sucesso com a Chave API #${currentApiKeyIndex + 1}.`);
                    console.log("Resposta bruta da IA:", aiResponseText);
                    lastAiResponse = aiResponseText;
                    return aiResponseText;
                }
                const errorData = await response.json();
                const errorMessage = errorData.error?.message || `Erro ${response.status}`;
                console.warn(`Chave API #${currentApiKeyIndex + 1} falhou: ${errorMessage}. Tentando a próxima...`);
                lastAiResponse = `Falha na Chave #${currentApiKeyIndex + 1}: ${errorMessage}`;
            } catch (error) {
                console.warn(`Erro na requisição com a Chave API #${currentApiKeyIndex + 1}: ${error.message}. Tentando a próxima...`);
                lastAiResponse = `Falha na Chave #${currentApiKeyIndex + 1}: ${error.message}`;
            }
            currentApiKeyIndex = (currentApiKeyIndex + 1) % GEMINI_API_KEYS.length;
        }
        alert("Todas as chaves de API falharam. Verifique suas chaves e cotas no Google AI Studio.");
        return null;
    }

    async function performAction(aiAnswerText, quizData) {
        if (!aiAnswerText) return;

        // Função auxiliar para pegar a cor de um elemento, inclusive de gradientes
        const getElementColor = (element) => {
            const style = window.getComputedStyle(element);
            const bgImage = style.backgroundImage;
            if (bgImage && bgImage.includes('gradient')) {
                const match = bgImage.match(/rgb\(\d+, \d+, \d+\)/);
                if (match) return match[0];
            }
            return style.backgroundColor || 'rgba(0, 255, 0, 0.5)';
        };

        switch (quizData.questionType) {
            case 'multi_dropdown':
                const answers = aiAnswerText.split('\n').map(line => {
                    const match = line.match(/\[RESPOSTA (\d+)\]:\s*(.*)/i);
                    if (!match) return null;
                    return {
                        index: parseInt(match[1], 10) - 1,
                        answer: match[2].trim().replace(/["'`]/g, '')
                    };
                }).filter(Boolean);

                for (const res of answers) {
                    const dd = quizData.dropdowns[res.index];
                    if (dd) {
                        dd.button.click();
                        try {
                            const optionElements = await waitForElement('.v-popper__popper--shown button.dropdown-option', true, 2000);
                            const targetOption = Array.from(optionElements).find(el => el.innerText.trim() === res.answer);
                            if (targetOption) {
                                targetOption.click();
                            } else {
                                console.error(`Opção "${res.answer}" não encontrada para o dropdown #${res.index + 1}`);
                                document.body.click(); // Fecha o menu se não achar
                            }
                            await new Promise(r => setTimeout(r, 300)); // Pausa entre ações
                        } catch (e) {
                            console.error(`Erro ao tentar selecionar para o dropdown #${res.index + 1}: ${e.message}`);
                            document.body.click();
                            await new Promise(r => setTimeout(r, 200));
                        }
                    }
                }
                break;

            case 'multi_drag_into_blank':
                const highlightColors = ['#FFD700', '#00FFFF', '#FF00FF', '#7FFF00', '#FF8C00', '#DA70D6'];
                let colorIndex = 0;
                const cleanPairPartMulti = (str) => str.replace(/[`"']/g, '').trim();
                const pairingsMulti = aiAnswerText.split('\n').filter(line => line.includes('->')).map(line => {
                    const parts = line.split('->');
                    return parts.length === 2 ? [cleanPairPartMulti(parts[0]), cleanPairPartMulti(parts[1])] : null;
                }).filter(Boolean);
                if (pairingsMulti.length === 0) { console.error("Não foi possível extrair pares válidos da resposta da IA."); return; }
                const draggableMap = new Map(quizData.draggableOptions.map(i => [i.text, i.element]));
                const dropZoneMap = new Map(quizData.dropZones.map(i => [i.prompt, i.blankElement]));
                for (const [promptText, optionText] of pairingsMulti) {
                    const bestPromptMatch = [...dropZoneMap.keys()].find(key => key.includes(promptText) || promptText.includes(key));
                    const blankEl = dropZoneMap.get(bestPromptMatch);
                    const optionEl = draggableMap.get(optionText);
                    if (blankEl && optionEl) {
                        const color = highlightColors[colorIndex % highlightColors.length];
                        const highlightStyle = `box-shadow: 0 0 15px 5px ${color}; border-radius: 4px;`;
                        blankEl.style.cssText = highlightStyle;
                        optionEl.style.cssText = highlightStyle;
                        colorIndex++;
                    } else {
                        console.warn(`Par não encontrado no DOM: "${promptText}" -> "${optionText}"`);
                    }
                }
                break;

            case 'equation':
                const KEYPAD_MAP = {
                    '0': 'icon-fas-0', '1': 'icon-fas-1', '2': 'icon-fas-2', '3': 'icon-fas-3', '4': 'icon-fas-4',
                    '5': 'icon-fas-5', '6': 'icon-fas-6', '7': 'icon-fas-7', '8': 'icon-fas-8', '9': 'icon-fas-9',
                    '+': 'icon-fas-plus', '-': 'icon-fas-minus', '*': 'icon-fas-times', '×': 'icon-fas-times',
                    '/': 'icon-fas-divide', '÷': 'icon-fas-divide', '=': 'icon-fas-equals', '.': 'icon-fas-period',
                    '<': 'icon-fas-less-than', '>': 'icon-fas-greater-than',
                    '≤': 'icon-fas-less-than-equal', '≥': 'icon-fas-gre
