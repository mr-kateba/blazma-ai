<div dir="rtl">

<p align="center"><img src="branding/logo.svg" width="88" alt="شعار Nakhla AI"></p>

<h1 align="center">Nakhla AI</h1>

<p align="center"><b>ذكاء اصطناعي كامل يشتغل على جهازك، بواجهة عربية.</b><br>مجاني، ومفتوح المصدر، وبدون اشتراك. محادثاتك وملفاتك ما تطلع من جهازك.<br>كانت تسمى Blazma AI سابقاً.</p>

<p align="center">
<a href="https://github.com/mr-kateba/blazma-ai/releases/latest"><b>⬇ نزّل آخر نسخة</b></a> ·
<a href="https://github.com/mr-kateba/blazma-launcher-releases/releases/latest">مُشغّل نخلة (كل الأدوات)</a> ·
<a href="#english">English</a>
</p>

![المحادثة](docs/screenshots/chat.png)

## وش يسوي

- **محادثة مع موديلات مفتوحة على كرت الشاشة أو المعالج:** تفهم الصور والملفات، وتبحث في الإنترنت، وتجيب من مستنداتك، وتسمع صوتك، وتقرأ ردودها، وترسم صور.
- **محركات تختار منها:** llama.cpp بنسخة تناسب كرتك (NVIDIA أو AMD أو Intel أو المعالج)، أو موديلات Ollama وLM Studio اللي عندك.
- **VS Code كامل داخل البرنامج،** والذكاء داخله مربوط بالموديل اللي على جهازك.
- **لوحة «جهازي»:** كرت الشاشة والمعالج والذاكرة والحرارة وسحب الطاقة لحظة بلحظة.
- **في أي برنامج:** المساعد السريع (Alt+Space) على النص المحدد، ومهام مجدولة، وأدوات MCP، وواجهة برمجية بصيغة OpenAI على `127.0.0.1` (معطّلة افتراضياً).

## الصور

| المحركات | الموديلات |
|---|---|
| ![المحركات](docs/screenshots/engines.png) | ![الموديلات](docs/screenshots/models.png) |

![جهازي](docs/screenshots/device.png)

## التنزيل

1. نزّل `Nakhla-AI-Setup-<الإصدار>.exe` من [آخر إصدار](https://github.com/mr-kateba/blazma-ai/releases/latest)، أو ثبّته من [مُشغّل نخلة](https://github.com/mr-kateba/blazma-launcher-releases/releases/latest).
   - البرنامج غير موقّع بشهادة مايكروسوفت، فقد يطلع تحذير SmartScreen: اضغط «مزيد من المعلومات» ثم «تشغيل على أي حال».
2. أول مرة يفحص جهازك، ويقترح الموديل والمحرك المناسبين، وينزّلهم مرة وحدة.
3. **التحديثات:** يطلع شريط فوق لما تنزل نسخة جديدة، وتحدّث منه بضغطة. التحديث موقّع (ed25519) ويُرفض لو توقيعه غلط.

من عنده Blazma AI: التحديث يركب فوقه في نفس المكان، ومحادثاتك وموديلاتك وإعداداتك تبقى كما هي بدون تنزيل من جديد.

**المتطلبات:** ويندوز 10 أو 11 (64 بت)، ومساحة بقدر الموديل (1 إلى 8 جيجا للموديلات المقترحة). كرت الشاشة يعطي أفضل سرعة، وبدونه يشتغل على المعالج بموديل صغير.

## البناء من المصدر

المتطلبات: ويندوز، و[Node.js](https://nodejs.org) (LTS)، و[Git](https://git-scm.com).

```powershell
git clone https://github.com/mr-kateba/blazma-ai.git
cd blazma-ai
npm install
npm start          # تشغيل
npm run dist       # ملف التنصيب في dist\
```

التفاصيل في [CONTRIBUTING.md](CONTRIBUTING.md) و[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## الخصوصية

- ما فيه تحليلات ولا تتبع، والمحادثات والمستندات وتسجيلات الصوت تبقى على جهازك.
- الإنترنت يُستخدم فقط لتنزيل المحركات (GitHub) والموديلات (Hugging Face) والأدوات اللي توافق عليها، وللبحث في الإنترنت لما يقرر الموديل (نص البحث فقط إلى DuckDuckGo، وتقدر توقفه)، ولسؤال GitHub عن رقم آخر إصدار (تقدر توقفه).
- كل الخوادم المحلية على `127.0.0.1` فقط، بمفتاح عشوائي لكل تشغيل.

## الرخصة

- التطبيق: [MIT](LICENSE).
- llama.cpp وwhisper.cpp وstable-diffusion.cpp وVSCodium وPiper وelectron-updater وKaTeX وMermaid: MIT. إضافة Continue وpdf.js وموديلات Qwen وGemma وZ-Image Turbo: Apache-2.0. محرك Magnitude (يُنزَّل عند تشغيله): Apache-2.0، نص الرخصة في [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). mammoth: BSD-2-Clause. رخصة كل موديل مكتوبة في صفحة الموديلات.
- الخطوط: IBM Plex Sans Arabic وReadex Pro، رخصة SIL Open Font License 1.1 (`src/renderer/fonts/`).

</div>

---

<a id="english"></a>
## English

**Nakhla AI** (formerly Blazma AI) is a free, open-source Windows app with an Arabic (RTL) interface and an optional English one. Everything runs on your computer: no subscription, and your chats and files stay on your machine.

- **Chat with open models** on your GPU or CPU: images and files, web search, answers from your own documents, voice input, read-aloud, image generation, model comparison, live HTML preview, math and diagrams, memory, personas.
- **Engines:** the llama.cpp build for your hardware (CUDA, Vulkan, ROCm, SYCL, OpenVINO, CPU), each downloaded and tested before use, or your **Ollama** / **LM Studio** models.
- **VS Code** (VSCodium) inside the app, with Continue wired to the local model.
- **My device:** live GPU, CPU, memory, temperature and power readings with alerts.

**Download:** `Nakhla-AI-Setup-<version>.exe` from the [latest release](https://github.com/mr-kateba/blazma-ai/releases/latest), or install it from the [Nakhla launcher](https://github.com/mr-kateba/blazma-launcher-releases/releases/latest). Blazma AI users get it as a signed in-place update; chats, models and settings are kept.

**Build from source:** `npm install`, then `npm start` (run) or `npm run dist` (installer).

**Privacy:** no telemetry. The network is used only for engines, models and tools you agree to, web search when enabled, and the version check (can be turned off). Local servers bind to 127.0.0.1.

**License:** MIT. Third-party licences are listed above.
