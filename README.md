<div align="center">
  <img src="docs/assets/brand/logo-eyes.webp" width="96" height="96" alt="شعار AnyModelBot: عينان بسيطتان" />
  <h1>Dotg</h1>
  <p><strong>مساعد ذكاء اصطناعي شخصي، يعمل على جهازك ويجمع روبوتاتك وأدواتك في مكان واحد.</strong></p>
  <p>
    <a href="https://github.com/wawwet/dotg">المستودع</a> ·
    <a href="https://github.com/modelflare-ai/AnyModelBot">المشروع الأصلي AnyModelBot</a> ·
    <a href="LICENSE">الترخيص</a>
  </p>
</div>

> **عن Dotg:** هذه النسخة مبنية على مشروع [AnyModelBot](https://github.com/modelflare-ai/AnyModelBot)، وموجودة هنا باسم Dotg. يظل اسم AnyModelBot ظاهرًا في بعض أجزاء التطبيق والملفات؛ أما هذا المستودع فيقدّم نسخة المشروع مع توثيق خاص به. لم تُنشر هنا بعد حزم تثبيت مستقلة؛ يمكنك تشغيله من المصدر.

## ما الذي يقدمه؟

- أنشئ روبوتات متعددة، لكل واحد منها إعداداته ومساحة عمله وذاكرته.
- استخدم نماذج الذكاء الاصطناعي عبر Modelflare أو اربط واجهات API المدعومة بمفاتيحك الخاصة.
- تواصل مع الروبوتات من واجهة الويب المحلية أو اربط قنوات محادثة مدعومة، مثل WeChat iLink وFeishu وTelegram وSlack وDiscord.
- أنجز مهام الملفات والأوامر، مع حدود صلاحيات وموافقات للعمليات الحساسة أو التي تتجاوز مساحة العمل.
- أدر المهام المجدولة، وتابع المهام الجارية والعناصر التي تنتظر موافقتك.
- شغّل التطبيق على Windows أو macOS أو Linux، أو شغّل واجهته محليًا من المصدر.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/chat-dark.webp">
  <img src="docs/assets/screenshots/chat-light.webp" alt="واجهة Dotg للمحادثة واختيار النموذج" width="100%">
</picture>

## التشغيل من المصدر

### المتطلبات

- Node.js **22.13 أو أحدث**.
- Go **1.26.8 أو أحدث** لبناء المكوّنات المضمّنة.
- Git.

### البدء

```bash
git clone https://github.com/wawwet/dotg.git
cd dotg
npm install
npm run setup
npm start
```

بعد بدء التشغيل، افتح [http://127.0.0.1:3600/](http://127.0.0.1:3600/) في المتصفح. عند أول تشغيل، اتبع خطوات التهيئة لإعداد النموذج والاتصالات. يستخدم `npm run setup` لإعداد وبناء البوابة المضمّنة؛ وقد يحتاج إلى تنزيل مكوّنات أثناء الإعداد.

للتطوير مع إعادة تشغيل تلقائية:

```bash
npm run dev
```

لفحص الأنواع وتشغيل الاختبارات:

```bash
npm run typecheck
npm test
```

تجد تفاصيل البناء والتطوير في [`docs/development.md`](docs/development.md)، وخيارات البيئة في [`.env.example`](.env.example).

للمطورين: [Colab والتعاون والمزامنة](docs/colab.md) · [Composition](docs/composition.md) · [Boards API](docs/boards.md) · [React UI](docs/hairline-ui.md).

## الخصوصية والأمان

- واجهة التشغيل المحلية متاحة على `127.0.0.1:3600` افتراضيًا. لا تعرض المنفذ `3600` مباشرة على الإنترنت.
- الطلبات المرسلة إلى نماذج الذكاء الاصطناعي تمر عبر المزوّد الذي تختاره؛ راجع سياسات الاحتفاظ بالبيانات لدى المزوّد قبل إرسال معلومات حساسة.
- لا تضع مفاتيح API أو كلمات المرور أو رموز الجلسات في المستودع. خزّن إعداداتك محليًا، ولا تنشر ملفات الإعداد التي تحتوي على أسرار.
- راجع طلبات الأذونات والموافقات قبل السماح للروبوت بتنفيذ أوامر أو تعديل ملفات خارج نطاق العمل المتوقع.


## الأصل والترخيص

Dotg مبني على [AnyModelBot](https://github.com/modelflare-ai/AnyModelBot). نحتفظ بإشعار حقوق النشر والترخيص الأصليين وفق شروط [MIT](LICENSE)، كما تحتفظ بعض المكوّنات بإشعارات تراخيصها الخاصة.
