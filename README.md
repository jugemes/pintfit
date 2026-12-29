# Pintfit

飲んだお酒の記録（スマホ向け Web アプリ）。

**公開 URL：https://jugemes.github.io/pintfit/**

飲んだ量・時間・お店、休肝日と飲みすぎのリスク（厚生労働省のガイドライン）、体調と量の関係（何gから二日酔いになりやすいか）、体重・血圧・睡眠、お店のティア表と行きたいお店、みんなの行きたいお店（人数だけ）。話して入力（「生中2杯とハイボール1杯、しみずで」を記録の画面に入れる。iPhone は録音して Groq の無料枠で文字にする。Supabase の Edge Function「transcribe」、中身は supabase/functions/transcribe/index.ts、鍵は管理者メニューの「準備」で入れる）。飲み会の割り勘（お店ごとに払った人から、だれがだれに渡すかを出す）。月のふりかえり（画像で保存）。電波がないときも記録でき、つながったら送る。CSV の書き出しと取り込み。みんなの今日（人数と平均だけ）、WIN のお知らせと勝利のひとこと、❤️。スマホへの通知と決まった時間の通知（翌朝の体調・夜・月のふりかえり・飲んでいる間の水のリマインド。Supabase の Edge Function「notify」、中身は supabase/functions/notify/index.ts）。管理者メニュー（分析・登録者の一覧と利用停止・退会・操作の記録・利用の推移・見回り・運営からのお知らせ・SQL の準備状況）。iPhone のヘルスケアへの記録（ショートカット経由）、ダークモード、使い方のページ。

- 素の HTML / CSS / JavaScript ＋ Supabase（supabase-js v2 を CDN から読み込み）
- `schema.sql` を Supabase の SQL Editor で実行してから使います
- GitHub Pages（main ブランチ / ルート）でそのまま公開できます
- 更新したときは `index.html` 内の `?v=` の数字を上げると、すぐ反映されます
- パスワード再設定のメールを使うには、Supabase の Authentication → URL Configuration で Site URL を公開 URL にします
