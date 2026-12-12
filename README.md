# نبضِ خبر (Nabz-e Khabar)

وب‌اپلیکیشن خبری شخصی، سریع و بدون هزینه (Zero-Cost) آماده برای دیپلوی روی Vercel.

## ساختار فایل‌ها

```text
nabz-khabar/
├── index.html      # رابط کاربری تک‌فایلی (Tailwind CSS CDN + Vanilla JS)
├── api/
│   └── news.js     # Vercel Serverless Function (دریافت موازی RSS، حذف تکرار، کش Edge)
├── package.json    # فعال‌سازی ES Modules بدون هیچ پکیج اضافی
└── vercel.json     # تنظیمات مسیریابی و هدرها
```

## راهنمای دیپلوی رایگان روی Vercel (در کمتر از ۲ دقیقه)

### روش ۱: دیپلوی از طریق GitHub (پیشنهادی)
1. این پوشه را در یک ریپازیتوری جدید در GitHub قرار دهید (`git init && git add . && git commit -m "init"`).
2. وارد [vercel.com](https://vercel.com) شوید و روی **Add New → Project** کلیک کنید.
3. ریپازیتوری `nabz-khabar` را انتخاب کنید.
4. بخش **Framework Preset** را روی **Other** بگذارید (نیاز به هیچ Build Command نیست).
5. روی **Deploy** کلیک کنید؛ در چند ثانیه اپلیکیشن شما با آدرس اختصاصی آماده است.

### روش ۲: دیپلوی مستقیم با Vercel CLI
```bash
npm i -g vercel
cd nabz-khabar
vercel --prod
```
