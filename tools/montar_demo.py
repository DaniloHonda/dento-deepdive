"""Monta app/ com o front real do Dento ligado à API falsa (app/demo/).

Uso (com o repositório hermes-app ao lado deste):
    python tools/montar_demo.py [caminho/do/hermes-app]

Copia static/index.html, css/ e js/ (o avatar vira demo/avatar.svg); troca os caminhos absolutos por relativos
(o deep dive roda em /dento-deepdive/app/), tira manifest e service worker e injeta
demo/api-falsa.js antes de app.js e demo/demo-pos.js depois. Os dados de investimentos
saem de investimentos.normalizar(), a mesma função do servidor, com uma carteira fictícia.
"""
import json
import re
import shutil
import sys
from pathlib import Path

AQUI = Path(__file__).resolve().parent.parent
APP = Path(sys.argv[1]) if len(sys.argv) > 1 else AQUI.parent / "hermes-app"
DESTINO = AQUI / "app"

CARTEIRA = [  # fictícia
    {"type": "FIXED_INCOME", "subtype": "CDB", "name": "CDB Banco Exemplo", "balance": 18250.40, "amountOriginal": 16000, "amountProfit": 2250.40,
     "rateType": "CDI", "rate": 110, "dueDate": "2027-08-15T00:00:00Z", "issuer": "Banco Exemplo", "lastTwelveMonthsRate": 12.1},
    {"type": "FIXED_INCOME", "subtype": "TREASURY", "name": "Tesouro IPCA+ 2035", "balance": 9420.10, "amountOriginal": 8800, "amountProfit": 620.10,
     "rateType": "IPCA", "fixedAnnualRate": 6.2, "dueDate": "2035-05-15T00:00:00Z"},
    {"type": "FIXED_INCOME", "subtype": "LCI", "name": "LCI Exemplo", "balance": 5100.00, "amountOriginal": 5000, "amountProfit": 100,
     "rateType": "CDI", "rate": 95, "dueDate": "2027-01-10T00:00:00Z", "issuer": "Banco Exemplo"},
    {"type": "EQUITY", "subtype": "STOCK", "name": "ITUB4", "code": "ITUB4", "balance": 4180.00, "quantity": 110, "value": 38.0, "amountOriginal": 3700, "lastMonthRate": 2.4},
    {"type": "EQUITY", "subtype": "REAL_ESTATE_FUND", "name": "HGLG11", "code": "HGLG11", "balance": 3240.00, "quantity": 20, "value": 162.0, "amountOriginal": 3400, "lastMonthRate": -1.1},
    {"type": "MUTUAL_FUND", "subtype": "MULTIMARKET_FUND", "name": "Fundo Multimercado Exemplo", "balance": 6890.55, "amountOriginal": 6500, "lastTwelveMonthsRate": 9.8},
    {"type": "SECURITY", "subtype": "PGBL", "name": "Previdência PGBL Exemplo", "balance": 7300.00, "amountOriginal": 6900},
]


def main():
    static = APP / "static"
    if not (static / "index.html").is_file():
        sys.exit(f"não achei {static / 'index.html'}")
    for sub in ("css", "js"):
        shutil.rmtree(DESTINO / sub, ignore_errors=True)
        shutil.copytree(static / sub, DESTINO / sub)
    (DESTINO / "dento.jpg").unlink(missing_ok=True)  # o avatar real não é publicado; a demo usa demo/avatar.svg

    html = (static / "index.html").read_text(encoding="utf-8")
    html = re.sub(r'\s*<link rel="(manifest|apple-touch-icon)"[^>]*>', "", html)
    html = html.replace('<link rel="stylesheet" href="/css/app.css">', '<link rel="stylesheet" href="/css/app.css">\n<link rel="stylesheet" href="demo/demo.css">')
    html = html.replace('href="/css/', 'href="css/').replace('src="/js/', 'src="js/').replace('"/dento.jpg"', '"demo/avatar.svg"')
    html = html.replace('href="/segundo-cerebro"', 'href="#"')
    html = re.sub(r'<link rel="icon"[^>]*>', '<link rel="icon" href="demo/avatar.svg" type="image/svg+xml">', html, count=1)
    html = html.replace("<title>Dento</title>", "<title>Dento · demonstração</title>\n<meta name=\"robots\" content=\"noindex\">")
    primeiro = re.search(r'<script src="js/', html).start()
    html = html[:primeiro] + '<script src="demo/api-falsa.js"></script>\n' + html[primeiro:]
    html = html.replace("</body>", '<script src="demo/demo-pos.js"></script>\n</body>', 1)
    if re.search(r'(src|href)="/(?!/)', html):
        sys.exit("ainda há caminho absoluto no index.html da demonstração")
    (DESTINO / "index.html").write_text(html, encoding="utf-8", newline="\n")

    sys.path.insert(0, str(APP))
    import investimentos
    dados = investimentos.normalizar(CARTEIRA, agora=0)
    api = DESTINO / "demo" / "api-falsa.js"
    texto = api.read_text(encoding="utf-8")
    texto = re.sub(r"const INVEST = .*?;\n", lambda m: "const INVEST = " + json.dumps(dados, ensure_ascii=False) + ";\n", texto, count=1, flags=re.S)
    api.write_text(texto, encoding="utf-8", newline="\n")
    print("demonstração montada em", DESTINO)


if __name__ == "__main__":
    main()
