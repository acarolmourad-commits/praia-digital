#!/usr/bin/env python3
"""Verify that the first contact for a seasonal listing stays manual and minimal."""

from html.parser import HTMLParser
from pathlib import Path
import re
import sys
from urllib.parse import parse_qs, urlsplit


class Page(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.elements = []
        self.visible = []
        self.in_metadata = False

    def handle_starttag(self, tag, attrs):
        self.elements.append((tag, dict(attrs)))
        if tag == "head":
            self.in_metadata = True

    def handle_endtag(self, tag):
        if tag == "head":
            self.in_metadata = False

    def handle_data(self, data):
        if not self.in_metadata:
            self.visible.append(data.strip())


def verify(html):
    page = Page()
    page.feed(html)
    parsed = page.elements
    visible = " ".join(part for part in page.visible if part)
    assert not set(tag for tag, _ in parsed) & {"form", "input", "textarea", "select", "button", "iframe"}
    assert not [name for _, attrs in parsed for name in attrs if name.lower().startswith("on")]
    assert all(attrs.get("type") == "application/ld+json" and "src" not in attrs
               for tag, attrs in parsed if tag == "script")
    assert not re.search(r"formsubmit|\bfetch\s*\(|\bXMLHttpRequest\b|wa\.me|whatsapp", html, re.I)

    canonical, = [a["href"] for tag, a in parsed if tag == "link" and a.get("rel") == "canonical"]
    assert canonical == "https://praia.digital/anunciar-temporada.html"
    assert sum(tag == "h1" for tag, _ in parsed) == 1
    assert sum(tag == "main" for tag, _ in parsed) == 1

    links = [attrs for tag, attrs in parsed if tag == "a"]
    draft, = [a for a in links if a.get("href", "").startswith("mailto:")]
    uri = urlsplit(draft["href"])
    assert uri.scheme == "mailto" and uri.path == "comercial@praia.digital"
    assert draft.get("aria-describedby") == "pd-season-help"
    assert any(attrs.get("id") == "pd-season-help" for _, attrs in parsed)
    expected_body = [
        "Olá! Gostaria de conversar sobre o anúncio de um imóvel de temporada.", "",
        "Cidade/UF e bairro ou praia:", "Tipo de imóvel:", "Capacidade máxima de hóspedes:",
        "Link público do anúncio (se houver):", "", "Obrigado!",
    ]
    assert parse_qs(uri.query, strict_parsing=True) == {
        "subject": ["Quero anunciar um imóvel de temporada"],
        "body": ["\r\n".join(expected_body)],
    }
    for note in (
        "Abrir rascunho de e-mail", "comercial@praia.digital", "nada é enviado automaticamente",
        "Não envie CPF, CNPJ, endereço completo, documentos ou dados de pagamento",
        "Nossa equipe analisa o pedido", "não publica o anúncio nem abre reservas",
    ):
        assert note in visible, note
    assert {a["href"] for a in links if a is not draft} == {
        "/", "/imoveis/", "/interesse.html", "/politica-de-privacidade.html", "/termos-de-uso.html",
    }


if __name__ == "__main__":
    source = sys.stdin.read() if sys.argv[1:] == ["--stdin"] else (
        Path(__file__).resolve().parents[1] / "anunciar-temporada.html"
    ).read_text(encoding="utf-8")
    verify(source)
    print("PASS: first contact stays manual, with only essential property details and preserved links")
