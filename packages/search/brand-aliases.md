# Search-only brand spellings

Pilot for Shinjuku, Ikebukuro and Tokyo, 2026-12-28 JST. These are query variants for existing tenant names. The links below document brand identity. The station bundles remain the source for tenant listings, floors, dates and route endpoints.

The index matches a full printed name before adding a spelling. It keeps the printed name in the result, even when the query is English. Punctuation, spacing and case use the existing search normalization. A brand shared by several floors can be searched with its floor, for example `HANDS 10F`. A printed range such as `南館 1F～5F` matches `Nitori 3F` and keeps the full label.

| Brand reference | Printed names covered | Example query |
|---|---|---|
| [Books Kinokuniya](https://store.kinokuniya.co.jp/store/books-kinokuniya-tokyo/) | Books Kinokuniya Tokyo, 紀伊國屋書店 | Kinokuniya |
| [Hands](https://store.hands.net/tokyo/floor/) | ハンズ | HANDS |
| [Nitori](https://shop.nitori-net.jp/nitori/spot/detail?code=0000000876) | ニトリ | Nitori |
| [Sanrio](https://stores.sanrio.co.jp/0119105) | サンリオショップ, サンリオ | Sanrio |
| [Yuzawaya](https://www.yuzawaya.co.jp/shop/) | ユザワヤ | Yuzawaya |
| [Itoya](https://www.ito-ya.co.jp/ext/store/itoya/shinjuku/index.html) | 伊東屋 | Itoya |
| [Starbucks](https://store.starbucks.co.jp/detail-945/) | スターバックス, スターバックス コーヒー, スターバックスコーヒー | Starbucks, Starbucks Coffee |
| [Tully's](https://shop.tullys.co.jp/detail/1000688) | タリーズコーヒー | Tully's |
| [Godiva](https://shop.godiva.co.jp/store/55053) | ゴディバ | Godiva |
| [Yoku Moku](https://yokumoku.co.jp/blogs/store/469) | ヨックモック | Yoku Moku |
| [Toraya](https://www.toraya-group.co.jp/shops/shop-15) | とらや | Toraya |
| [Lupicia](https://www.lupicia.com/search-stores/shop_search/) | ルピシア | Lupicia |
| [Shiseido](https://shop.shiseido.co.jp/shiseido/spot/detail?code=205021) | 資生堂 | Shiseido |
| [Shu Uemura](https://www.shuuemura.jp/about-the-brand.html) | シュウ ウエムラ | Shu Uemura |
| [Chanel](https://www.chanel.com/jp/faq/fashion/) | シャネル | Chanel |
| [Dior](https://www.dior.com/ja_jp/fashion/faq-couture) | ディオール | Dior |
| [Onitsuka Tiger](https://www.onitsukatiger.com/jp/ja-jp/brand/yellow-collection/store) | オニツカタイガー | Onitsuka Tiger |
| [ASICS](https://www.asics.com/jp/ja-jp/mk/asics-flagship-shinjuku) | アシックス | ASICS |
| [Adidas](https://www.adidas.jp/men) | アディダス | Adidas |
| [New Balance](https://shop.newbalance.jp/guide-faq-other.html) | ニューバランス | New Balance |

The short query `Kinokuniya` favors the bookstore. `Kinokuniya Bookstore` and the variant `紀伊国屋書店` identify the same bookstore. The grocery names `紀ノ国屋` and `KINOKUNIYA entrée` remain separate. No general kanji substitution or automatic transliteration is applied.
