<div dir="rtl">

<p align="center"><img src="branding/logo.svg" width="96" alt="شعار Blazma AI"></p>

<h1 align="center">Blazma AI</h1>

<p align="center"><b>ذكاء اصطناعي كامل يشتغل على جهازك، بواجهة عربية.</b><br>مجاني، ومفتوح المصدر، وبدون اشتراك. محادثاتك وملفاتك ما تطلع من جهازك.</p>

<p align="center">
<a href="https://github.com/mr-kateba/blazma-ai/releases/latest"><b>⬇ نزّل آخر نسخة</b></a> ·
<a href="CHANGELOG.md">سجل التغييرات</a> ·
<a href="#english">English</a>
</p>

![المحادثة](docs/screenshots/chat.png)

## وش فيه

- **محادثة مع موديلات مفتوحة على كرت الشاشة أو المعالج:** تفهم الصور والملفات، وتبحث في الإنترنت، وتجيب من مستنداتك، وتسمع صوتك، وتقرأ ردودها، وترسم صور.
- **محركات تختار منها:** llama.cpp بنسخة تناسب كرتك (NVIDIA أو AMD أو Intel أو المعالج)، أو موديلات Ollama وLM Studio اللي عندك.
- **VS Code كامل داخل البرنامج،** والذكاء داخله مربوط بالموديل اللي على جهازك.
- **لوحة «جهازي»:** كرت الشاشة والمعالج والذاكرة والحرارة وسحب الطاقة لحظة بلحظة.

## الصور

| المعاينة المباشرة للكود | VS Code |
|---|---|
| ![المعاينة](docs/screenshots/preview.png) | ![VS Code](docs/screenshots/vscode.png) |
| **المحركات** | **الموديلات** |
| ![المحركات](docs/screenshots/engines.png) | ![الموديلات](docs/screenshots/models.png) |
| **قارن بين موديلين** | **المعادلات والمخططات** |
| ![قارن](docs/screenshots/compare.png) | ![المعادلات والمخططات](docs/screenshots/diagram.png) |
| **Ctrl+K لكل الأوامر** | **جهازي** |
| ![الأوامر](docs/screenshots/palette.png) | ![جهازي](docs/screenshots/device.png) |
| **الإعدادات** | **المساعد السريع (Alt+Space)** |
| ![الإعدادات](docs/screenshots/settings.png) | ![المساعد السريع](docs/screenshots/quick.png) |

## التثبيت

1. نزّل `Blazma-AI-Setup-<الإصدار>.exe` من [آخر إصدار](https://github.com/mr-kateba/blazma-ai/releases/latest) وشغّله.
   - البرنامج غير موقّع بشهادة مايكروسوفت بعد، فقد يطلع تحذير SmartScreen: اضغط «مزيد من المعلومات» ثم «تشغيل على أي حال».
2. أول مرة يفحص جهازك، ويقترح الموديل والمحرك المناسبين، وينزّلهم مرة وحدة. بعدها جولة قصيرة تشرح كل صفحة.
3. **التحديثات:** لما تنزل نسخة جديدة يطلع لك شريط فوق، تحدّث منه بضغطة. البرنامج يتأكد من توقيع التحديث قبل تثبيته.

**المتطلبات:** ويندوز 10 أو 11 (64 بت)، ومساحة بقدر الموديل (من 1 إلى 8 جيجا للموديلات المقترحة). كرت شاشة يعطي أفضل سرعة، وبدونه يشتغل على المعالج بموديل صغير.

## المميزات

### المحادثة
- الرد يطلع كلمة بكلمة، مع منطقة «يفكّر» للموديلات اللي تفكّر، وزر إيقاف.
- إعادة التوليد وتعديل الرسائل مع حفظ النسخ السابقة والتنقل بينها.
- **قارن بين موديلين:** نفس السؤال لموديلين جنب بعض، وتعتمد الرد اللي يعجبك.
- **المعاينة المباشرة:** أي كود HTML يشتغل جنب المحادثة، ولو فيه خطأ تضغط «اطلب الإصلاح».
- المعادلات (LaTeX) والمخططات (Mermaid) تنرسم داخل الرد.
- الشخصيات (مترجم، مدرّس، مبرمج، مدقق لغوي…) وشخصياتك الخاصة بمستنداتها.
- **الذاكرة:** يتذكر معلومات عنك بين المحادثات، ويتعلم لحاله، وتقدر تقوله «انسَها».
- أوامر سريعة بكتابة `/` (ترجم، لخّص، صحّح، اشرح، أعد الصياغة…).
- المحادثات: بحث، ومجلدات، وتثبيت، وتصدير إلى Markdown أو PDF، ونسخة احتياطية فيها المحادثات والذاكرة والإعدادات.

### ملفاتك والإنترنت
- إرفاق صور وPDF وWord ونصوص وكود. العربي في PDF يُقرأ بالترتيب الصحيح.
- **مكتبتي:** يجيب من مجلدات مستنداتك ويذكر الملف، وتقدر تضيف صفحات ويب.
- **عقل جهازك:** يقرأ ملفاتك وقت فراغ الجهاز، فتسأله «وين العقد اللي فيه اسم أحمد؟».
- **وضع ملفاتي:** يرتّب ملفاتك وينقلها ويحوّل الصور لـPDF، بعد ما يوريك الخطة. وكل شي يرجع بضغطة «تراجع».
- **البحث في الإنترنت:** الموديل يقرر متى يبحث، والمصادر تحت الرد. و**البحث المعمّق** يطلع لك تقرير كامل بمصادره.
- **ترجمة ملف كامل:** Word أو PDF بنفس شكله.
- **تفريغ الصوت والفيديو** إلى نص بأوقاته، والسؤال عن محتواه.

### الصوت والصور
- الكتابة بالصوت (whisper.cpp)، يشتغل على كرت الشاشة ويطلع منه أول ما يخلص.
- زر «استمع» بصوت بلازما العربي (Piper) أو أصوات ويندوز.
- رسم الصور على جهازك (Z-Image Turbo).

### في أي برنامج
- **المساعد السريع (Alt+Space):** تحدد نص في أي برنامج، فيترجمه أو يلخصه أو يصححه ويحط الرد مكانه. ومع **Alt+Shift+Space** تسأله عن اللي على الشاشة.
- **المهام المجدولة:** سؤال يشتغل لحاله في الأيام والوقت اللي تحددها.
- **أدوات MCP:** اربط أدوات خارجية بالموديل.
- **الواجهة البرمجية (API):** برامجك الثانية تستخدم الموديل بصيغة OpenAI على `127.0.0.1`. معطّلة افتراضياً.

### الأداء والتحكم
- يختار الموديل والمحرك المناسبين لكرتك، ويخلي مكان فاضي في ذاكرة الكرت عشان ما يبطأ الموديل لما تشغّل لعبة أو فيديو، وينبّهك لو امتلت.
- ضغط ذاكرة المحادثة (KV cache) لمحادثات أطول، وإخراج الموديل من الذاكرة وقت الفراغ.
- واجهة عربية كاملة، وإنجليزية اختيارية، ووضع فاتح وداكن.

### الاختصارات

| الاختصار | وش يسوي |
|---|---|
| `Ctrl+K` | كل الأوامر والصفحات والموديلات والمحادثات في مربع واحد |
| `Ctrl+N` | محادثة جديدة |
| `Ctrl+1` إلى `Ctrl+7` | الصفحات |
| `Alt+Space` | المساعد السريع على النص المحدد في أي برنامج |
| `/` | الأوامر السريعة في مربع الكتابة |

## المحركات

المحرك هو البرنامج اللي يشغّل الموديل. من صفحة **المحركات** تشوف كل واحد بمميزاته وسلبياته، والبرنامج يعلّم الأنسب لجهازك. أي محرك تختاره ينزل ويتجرّب على جهازك قبل ما يشتغل عليه الموديل، ولو ما اشتغل يبقى المحرك اللي قبله.

| المحرك | لمين | ملاحظة |
|---|---|---|
| llama.cpp · CUDA | كروت NVIDIA | الأسرع على NVIDIA، ويختار أحدث نسخة CUDA يدعمها تعريفك |
| llama.cpp · Vulkan | أي كرت (AMD وIntel وNVIDIA) | تحميل صغير، ويحتاج تعريف كرت سليم |
| llama.cpp · ROCm | كروت AMD Radeon الحديثة | أسرع من Vulkan على كروت Radeon المدعومة |
| llama.cpp · SYCL | كروت Intel Arc | |
| llama.cpp · OpenVINO | أجهزة Intel (المعالج والرسوميات المدمجة وNPU) | |
| llama.cpp · المعالج | أي جهاز | للموديلات الصغيرة |
| Ollama | لو عندك Ollama | يستخدم موديلاتك اللي فيه بدون تحميل ثاني |
| LM Studio | لو عندك LM Studio | شغّل الخادم المحلي فيه (Developer ← Start Server) |

المحركات تنزل من [إصدارات llama.cpp الرسمية](https://github.com/ggml-org/llama.cpp/releases)، ويُتحقق من حجم كل ملف وبصمته SHA-256.

## الموديلات

| الموديل | الجهة | الملف على Hugging Face | حجم التنزيل | الرخصة | يعمل كاملاً على |
|---|---|---|---|---|---|
| Gemma 4 12B QAT | Google · أمريكا | `unsloth/gemma-4-12B-it-qat-GGUF:UD-Q4_K_XL` | 6.72 GB | Apache-2.0 | كرت 10 جيجابايت (مُجرَّب ومقترح، الأدق) |
| Gemma 4 12B | Google · أمريكا | `unsloth/gemma-4-12b-it-GGUF:UD-Q4_K_XL` | 7.37 GB | Apache-2.0 | كرت 10 جيجابايت (مُجرَّب) |
| Qwen3.5 9B | Alibaba · Qwen · الصين | `unsloth/Qwen3.5-9B-GGUF:Q4_K_M` | 5.68 GB | Apache-2.0 | كرت 8 جيجابايت (مُجرَّب ومقترح) |
| Qwen3.5 4B | Alibaba · Qwen · الصين | `unsloth/Qwen3.5-4B-GGUF:Q4_K_M` | 2.74 GB | Apache-2.0 | كرت 4 جيجابايت (مُجرَّب ومقترح) |
| Qwen3.5 2B | Alibaba · Qwen · الصين | `unsloth/Qwen3.5-2B-GGUF:Q4_K_M` | 1.28 GB | Apache-2.0 | المعالج أو أي كرت (مُجرَّب ومقترح) |
| Qwen3.5 0.8B | Alibaba · Qwen · الصين | `unsloth/Qwen3.5-0.8B-GGUF:Q4_K_M` | 0.74 GB | Apache-2.0 | المعالج أو أي كرت |
| Gemma 4 E2B | Google · أمريكا | `unsloth/gemma-4-E2B-it-GGUF:Q4_K_M` | 4.09 GB | Apache-2.0 | المعالج أو أي كرت |
| ALLaM 7B | سدايا · السعودية | `bartowski/ALLaM-AI_ALLaM-7B-Instruct-preview-GGUF:Q4_K_M` | 4.26 GB | Apache-2.0 | كرت 6 جيجابايت |
| Falcon H1 7B | TII · الإمارات | `tiiuae/Falcon-H1-7B-Instruct-GGUF:Q4_K_M` | 4.60 GB | Falcon LLM License | كرت 6 جيجابايت |
| Gemma 4 E4B | Google · أمريكا | `unsloth/gemma-4-E4B-it-GGUF:Q4_K_M` | 5.97 GB | Apache-2.0 | كرت 8 جيجابايت |
| MiMo V2.6 9B | Xiaomi · الصين | `bartowski/MiMo-V2.6-Distill-Qwen-9B-GGUF:Q4_K_M` | 6.76 GB | MIT | كرت 8 جيجابايت |
| gpt-oss 20B | OpenAI · أمريكا | `unsloth/gpt-oss-20b-GGUF:Q4_K_M` | 11.62 GB | Apache-2.0 | كرت 12 جيجابايت |
| ERNIE 4.5 21B Thinking | Baidu · الصين | `unsloth/ERNIE-4.5-21B-A3B-Thinking-GGUF:Q4_K_M` | 13.33 GB | Apache-2.0 | كرت 14 جيجابايت |
| Fanar 2 27B | QCRI · قطر | `mradermacher/Fanar-2-27B-Instruct-i1-GGUF:i1-Q4_K_M` | 16.55 GB | Apache-2.0 | كرت 17 جيجابايت |
| Qwen3.8 27B | Alibaba · Qwen · الصين | `unsloth/Qwen3.8-27B-GGUF:UD-Q4_K_M` | 17.40 GB | Apache-2.0 | كرت 18 جيجابايت |
| GLM 4.7 Flash | Zhipu · Z.ai · الصين | `unsloth/GLM-4.7-Flash-GGUF:UD-Q4_K_XL` | 17.52 GB | MIT | كرت 18 جيجابايت |
| Qwen3 Coder 30B | Alibaba · Qwen · الصين | `unsloth/Qwen3-Coder-30B-A3B-Instruct-GGUF:UD-Q4_K_XL` | 17.67 GB | Apache-2.0 | كرت 18 جيجابايت |
| Gemma 4 26B A4B | Google · أمريكا | `unsloth/gemma-4-26B-A4B-it-GGUF:UD-Q4_K_XL` | 18.21 GB | Apache-2.0 | كرت 18 جيجابايت |
| Gemma 4 31B | Google · أمريكا | `unsloth/gemma-4-31B-it-GGUF:Q4_K_M` | 19.52 GB | Apache-2.0 | كرت 20 جيجابايت |
| Qwen3.6 35B A3B | Alibaba · Qwen · الصين | `unsloth/Qwen3.6-35B-A3B-GGUF:UD-Q4_K_M` | 23.04 GB | Apache-2.0 | كرت 23 جيجابايت |
| Hunyuan MT 7B | Tencent · الصين | `mradermacher/Hunyuan-MT-7B-GGUF:Q4_K_M` | 4.62 GB | Tencent Hunyuan Community License (لا تشمل الاتحاد الأوروبي وبريطانيا وكوريا الجنوبية) | كرت 6 جيجابايت |
| Hunyuan 7B | Tencent · الصين | `bartowski/tencent_Hunyuan-7B-Instruct-GGUF:Q4_K_M` | 4.62 GB | Tencent Hunyuan Community License (لا تشمل الاتحاد الأوروبي وبريطانيا وكوريا الجنوبية) | كرت 6 جيجابايت |
| Aya Expanse 8B | Cohere · كندا | `bartowski/aya-expanse-8b-GGUF:Q4_K_M` | 5.06 GB | CC-BY-NC-4.0 (للاستخدام غير التجاري فقط) | كرت 6 جيجابايت |
| Step 3.7 Flash | StepFun · الصين | `unsloth/Step-3.7-Flash-GGUF:UD-Q2_K_XL` | 65.79 GB | Apache-2.0 | كرت 63 جيجابايت |
| Qwen3.8 Flash Next | Alibaba · Qwen · الصين | `unsloth/Qwen3.8-Flash-Next-GGUF:UD-Q2_K_XL` | 78.87 GB | Qwen Community License | كرت 75 جيجابايت |
| DeepSeek V4 Flash | DeepSeek · الصين | `unsloth/DeepSeek-V4-Flash-0731-GGUF:UD-Q2_K_XL` | 96.83 GB | MIT | كرت 92 جيجابايت |

- 26 موديلاً، منها 15 صينية (Qwen وXiaomi وBaidu وZhipu وTencent وDeepSeek وStepFun)، و3 عربية المنشأ (ALLaM من السعودية، وFalcon من الإمارات، وFanar من قطر).
- البرنامج يقترح فقط من الموديلات المجرّبة (Gemma 4 12B QAT وQwen3.5 9B و4B و2B). الباقي تختاره من صفحة الموديلات.
- جرّبنا بالعربية: Gemma 4 E2B وALLaM 7B وFalcon H1 7B وAya Expanse 8B (إجابات سليمة)، وHunyuan MT 7B (ترجمة دقيقة في الاتجاهين)، وQwen3.5 0.8B وHunyuan 7B (ضعيفان بالعربية، ومذكور في وصفهما).
- العملاقة (DeepSeek V4 Flash وQwen3.8 Flash Next وStep 3.7 Flash) بضغط 2 بت (66 إلى 97 جيجابايت)، لأجهزة العمل القوية.
- **لم يُضَف:** Ling 3.0 (يعطي كلاماً مكسّراً أو يتوقف في المحرك الحالي)، وGLM 5.3 Flash (يحتاج نسخة من llama.cpp لم تُعتمد بعد)، وKimi K3 (1500 جيجابايت).
- **أي موديل آخر:** صفحة الموديلات تشغّل أي ملف GGUF موجود عندك: ملف، أو مجلد كامل (يُفحص بمجلداته الفرعية)، أو موديلات LM Studio (`~/.lmstudio/models`) وOllama، أو بالسحب والإفلات. الموديل المقسوم إلى أجزاء (`-00001-of-0000N`) يُضاف بجزئه الأول، والملفات تبقى في مكانها.
- **الواجهة البرمجية (API):** من الإعدادات تقدر تسمح لبرامجك الأخرى على نفس الجهاز باستخدام الموديل الذي يعمل، بصيغة OpenAI على `http://127.0.0.1:<المنفذ>/v1` وبمفتاح ثابت. معطّلة افتراضياً.
- **طبقات الكرت (تلقائي):** إذا لم يتسع الموديل في ذاكرة الكرت، يترك محرك llama.cpp جزءاً منه في ذاكرة الجهاز فيعمل أبطأ بدل أن يفشل. موديلات MoE (التي تشغّل جزءاً صغيراً من معاملاتها لكل كلمة) تبقى سريعة نسبياً بهذه الطريقة.
- الأحجام والرخص من صفحات الموديلات على Hugging Face.
- إعدادات التوليد لكل موديل (temperature وtop_p وtop_k وغيرها) مأخوذة من صفحة الموديل الأصلي. الموديل الذي لا تذكر صفحته إعدادات يستخدم إعدادات المحرك الافتراضية.
- على المعالج نوقف مرحلة التفكير، لأنها قد تؤخر الرد لدقائق.
- **صفحة الموديلات:**
  - تبدّل بين الموديلات بدون إعادة تشغيل البرنامج. الموديل غير المنزّل ينزل أولاً مع شريط تقدّم.
  - تحذف ملفات أي موديل من جهازك، إلا الموديل الذي يعمل الآن.
  - تضيف أي موديل GGUF من Hugging Face بصيغة `owner/repo-GGUF:QUANT`. البرنامج يتحقق أن المستودع والصيغة موجودان قبل الإضافة، ويحسب الحجم منه.
  - **الموديلات المضافة:** رخصتها مسؤوليتك، فراجعها في صفحتها على Hugging Face.

### على كرت RTX 5070 (12 جيجا)

| الموديل | الدقة في اختبارنا العربي | السرعة |
|---|---|---|
| Gemma 4 12B QAT (مع التفكير) | 19 من 20 | حوالي 67 توكن/ث |
| Gemma 4 12B | 17 من 20 | حوالي 61 توكن/ث |

- الاختبار: 20 سؤالاً بالعربي في مواضيع مختلفة، بإعدادات التوليد الموصى بها لكل موديل.
- إجابات المقارنة الأولى على المعالج في [docs/comparison](docs/comparison).

## لوحة "جهازي"

- **كرت الشاشة (NVIDIA):**
  - القراءات: الاستخدام، الذاكرة، سحب الطاقة وحدّه، الحرارة، المروحة، السرعة، حالة الأداء، وأسباب تخفيض السرعة.
  - المصدر: `nvidia-smi`. الحقول المطلوبة تُقرأ من `nvidia-smi --help-query-gpu` على جهازك نفسه، فلا نطلب حقلاً لا يعرفه تعريفك.
  - يُعرض أيضاً كم يأخذ الموديل من ذاكرة الكرت.
- **المعالج:**
  - القراءات: الاستخدام الكلي ولكل نواة، والسرعة الحالية، وعدد الأنوية والخيوط.
  - **حرارة المعالج وطاقته:** ويندوز لا يوفرها بدون تعريف خاص. إذا شغّلت [LibreHardwareMonitor](https://github.com/LibreHardwareMonitor/LibreHardwareMonitor) (مجاني ومفتوح المصدر، رخصة MPL-2.0) كمدير وفعّلت فيه Options ← Remote Web Server ← Run، تظهر القراءة في "جهازي". بدونه تظهر "غير متاح" مع السبب.
- **الذاكرة والتخزين والجهاز:** الذاكرة المستخدمة والمتاحة ونوعها وسرعتها، والمساحة الفاضية، وحجم الموديلات، ونسخة ويندوز، والبطارية.
- **حدود التنبيه:** الافتراضية مأخوذة من الحد الذي يعلنه الكرت نفسه ("GPU Max Operating Temp" في `nvidia-smi -q`). لـRTX 5070 الحد الرسمي 85 درجة حسب صفحة NVIDIA. تستطيع تغييرها من الإعدادات.
- **سحب الطاقة المعروض هو للكرت فقط.** قياس سحب الجهاز الكلي يحتاج جهاز قياس خارجي.
- **التحديث يتوقف** عندما تكون الصفحة مغلقة أو النافذة مصغّرة. بينما يعمل الموديل يبقى فحص خفيف للحرارة كل 10 ثوانٍ لإظهار التنبيهات.

## VS Code

صفحة «VS Code» فيها **المحرر الكامل** بنسخته المفتوحة [VSCodium](https://github.com/VSCodium/vscodium) (MIT) داخل نافذة البرنامج.

- ينزل أول مرة تفتح الصفحة بعد موافقتك (حوالي 140 ميجا)، ويُتحقق منه بـSHA-256.
- فيه كل شي: الطرفية، وتشغيل أي لغة عندك، وتصحيح الأخطاء، وGit، والإضافات من [Open VSX](https://open-vsx.org).
- **«ربط الذكاء بـVS Code»** يثبّت إضافة [Continue](https://github.com/continuedev/continue) (Apache-2.0) ويوجّهها للموديل اللي في بلازما، ويرد بالعربي.
- **إكمال الكود وأنت تكتب** بموديل برمجة صغير على جهازك (Qwen2.5-Coder 1.5B)، تقبل الاقتراح بـTab.
- زر «افتح في VS Code» على أي كود في المحادثة يحفظه كملف ويفتحه.
- ألوانه تتبع البرنامج. واجهة VS Code نفسها إنجليزية، لأن مايكروسوفت ما تصدر لها ترجمة عربية.
- **تنبيه:** هذا محرر حقيقي. الطرفية والإضافات تشتغل بصلاحياتك مثل VS Code العادي، والصفحة تقول ذلك قبل التثبيت.

## التشغيل من الكود المصدري

المتطلبات: ويندوز 10 أو 11، و[Node.js](https://nodejs.org) (نسخة LTS)، و[Git](https://git-scm.com).

```powershell
git clone https://github.com/mr-kateba/blazma-ai.git
cd blazma-ai
npm install
npm start
```

للتشخيص عند وجود مشكلة: `npm run diag`. يحفظ تقريراً في `diag-report.txt` بدون اسم المستخدم.

## الخصوصية والأمان

- ما فيه أي تحليلات أو تتبع (telemetry)، والمحادثات تبقى على جهازك.
- البرنامج يتصل بالإنترنت فقط من أجل:
  - تنزيل المحركات من GitHub، والموديلات من Hugging Face.
  - الأدوات اللي تطلبها بنفسك وبعد موافقتك: الصوت، والرسم، وصوت القراءة، وVS Code وإضافاته، وموديل «مكتبتي». كل ملف يُتحقق منه بحجمه وبصمته.
  - **البحث في الإنترنت** لما يقرر الموديل (تقدر توقفه من زر الكرة الأرضية). يُرسل نص البحث فقط إلى DuckDuckGo، والموديل ما يفتح إلا روابط من النتائج أو روابط كتبتها أنت، وما يفتح أي عنوان على جهازك أو شبكتك.
  - **التحقق من التحديثات** لما يفتح البرنامج: يسأل GitHub عن رقم آخر إصدار فقط (تقدر توقفه من الإعدادات ← التحديثات).
  - Ollama وLM Studio لو اخترتهم: الاتصال بهم على جهازك فقط.
- مستنداتك وتسجيلات الصوت ووصف الصور ما تطلع من جهازك.
- كل الخوادم المحلية تستمع على `127.0.0.1` فقط، بمفتاح عشوائي جديد لكل تشغيل، وما تقبل إلا طلبات البرنامج نفسه.
- الواجهة معزولة عن النظام، وعليها سياسة CSP صارمة، وردود الموديل تُعرض كنص فقط.
- التحديثات موقّعة (ed25519)، والبرنامج يرفض أي تحديث توقيعه غلط.

## الحدود المعروفة

- الموديل يقرر متى يبحث في الإنترنت، ومعلوماته بدون بحث تتوقف عند تاريخ تدريبه. الموديلات الصغيرة قد تخطئ في المعلومات والحساب.
- **رسم الصور** يحتاج حوالي 6.7 جيجا تنزيلاً، وموديل المحادثة يتوقف أثناء الرسم. على المعالج تاخذ الصورة دقائق.
- **Vulkan** يحتاج تعريف كرت سليم: في بعض الأجهزة يكون مسجّل غلط في ويندوز فما يشتغل، والبرنامج يرجع للمحرك اللي قبله.
- مع Ollama وLM Studio الصور غير مدعومة من بلازما.
- إذا انقفل البرنامج بالقوة («إنهاء المهمة») قد يبقى المحرك شغّال لين تفتح البرنامج مرة ثانية، وعندها يقفله.

## الرخصة والإسناد

- التطبيق: رخصة [MIT](LICENSE).
- محرك التشغيل: [llama.cpp](https://github.com/ggml-org/llama.cpp)، رخصة MIT. ينزّله التطبيق من إصداراته الرسمية.
- الموديلات: Qwen3.5 من Alibaba Cloud، وGemma 4 من Google، وكلاهما برخصة Apache-2.0. ملفات GGUF من [Unsloth](https://huggingface.co/unsloth).
- الخط: IBM Plex Sans Arabic، رخصة SIL Open Font License 1.1 ([src/renderer/fonts/OFL.txt](src/renderer/fonts/OFL.txt)).
- قراءة PDF: [pdf.js](https://github.com/mozilla/pdf.js) (Apache-2.0). قراءة Word: [mammoth](https://github.com/mwilliamson/mammoth.js) (BSD-2-Clause).
- المعادلات: [KaTeX](https://github.com/KaTeX/KaTeX) (MIT). المخططات: [Mermaid](https://github.com/mermaid-js/mermaid) (MIT). نص الرخصتين في `src/renderer/vendor/`.
- حرارة المعالج وطاقته (اختياري، يثبّته المستخدم بنفسه): [LibreHardwareMonitor](https://github.com/LibreHardwareMonitor/LibreHardwareMonitor) (MPL-2.0).
- البحث بالمعنى في "مكتبتي": [Qwen3-Embedding-0.6B](https://huggingface.co/Qwen/Qwen3-Embedding-0.6B-GGUF) (Apache-2.0)، يشغّله llama.cpp.
- الصوت إلى نص: [whisper.cpp](https://github.com/ggml-org/whisper.cpp) (MIT) وموديلات Whisper من OpenAI (MIT).
- رسم الصور: [stable-diffusion.cpp](https://github.com/leejet/stable-diffusion.cpp) (MIT) وموديل [Z-Image Turbo](https://huggingface.co/Tongyi-MAI/Z-Image-Turbo) من Tongyi-MAI (Apache-2.0)، بصيغة GGUF من [leejet](https://huggingface.co/leejet/Z-Image-Turbo-GGUF)، مع Qwen3 4B (Apache-2.0) لفهم الوصف.
- صوت القراءة: [Piper](https://github.com/rhasspy/piper) (MIT، إصدار 2023.11.14-2) مع espeak-ng وlibtashkeel المرفقين به، وصوت ar_JO "kareem" من [piper-voices](https://huggingface.co/rhasspy/piper-voices) (رخصته في بطاقته على Hugging Face).
- تحديث البرنامج: [electron-updater](https://github.com/electron-userland/electron-builder) (MIT).
- اختبارات التشغيل: [Playwright](https://github.com/microsoft/playwright) (Apache-2.0). المقطع الصوتي العربي في الاختبارات من [Arabic Speech Corpus](https://huggingface.co/datasets/tunis-ai/arabic_speech_corpus) لنوّار حلبي (CC BY 4.0).
- صفحة البرمجة: [VSCodium](https://github.com/VSCodium/vscodium) (MIT)، يُنزَّل عند أول استخدام. والذكاء داخله عبر إضافة [Continue](https://github.com/continuedev/continue) (Apache-2.0)، وإكمال الكود بموديل [Qwen2.5-Coder 1.5B](https://huggingface.co/ggml-org/Qwen2.5-Coder-1.5B-Q8_0-GGUF) (Apache-2.0).

</div>

---

<a id="english"></a>
## English

**Blazma AI** is a free, open-source Windows app with a fully Arabic (RTL) interface and an optional English one. Everything runs on your computer: no subscription, and your chats and files stay on your machine.

- **Chat with open models** on your GPU or CPU: pictures and files in, web search, answers from your own documents, voice input, read-aloud, image generation, side-by-side model comparison, a live HTML preview with "ask for a fix", math and diagrams, memory, personas.
- **Engines:** pick the llama.cpp build for your hardware (CUDA, Vulkan, ROCm, SYCL, OpenVINO, CPU) — each one is downloaded and tested before the model runs on it — or use the models of **Ollama** and **LM Studio** you already have.
- **The full VS Code** (VSCodium) inside the app, with the Continue extension wired to the local model, and code completion as you type.
- **My device:** live GPU, CPU, memory, temperature and power readings, with alerts (including when the graphics memory is about to overflow).
- **Anywhere:** Alt+Space quick assistant on the selected text in any app, scheduled tasks, MCP tools, an OpenAI-compatible local API (off by default).
- **Ctrl+K** command box, Ctrl+N new chat; signed in-app updates with an update bar at start.

**Run from source:** `npm install && npm start`.

**Privacy:** no telemetry. The network is used to download engines (GitHub), models (Hugging Face) and, after consent, the optional tools; for web search when the model decides (only the query goes to DuckDuckGo); and to ask GitHub for the latest version number at start (can be turned off). All local servers bind to 127.0.0.1 with a per-session random key and accept only the app's own origin. Updates are ed25519-signed.

**License:** MIT. llama.cpp, whisper.cpp, stable-diffusion.cpp, VSCodium and electron-updater are MIT. Continue, Qwen3.5, Gemma 4, Qwen3-Embedding and Z-Image Turbo are Apache-2.0. IBM Plex Sans Arabic is OFL-1.1. KaTeX and Mermaid are MIT.
