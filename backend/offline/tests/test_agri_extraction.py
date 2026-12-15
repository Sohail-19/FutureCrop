"""Synthetic PDF and HTML fixtures. No document downloads are needed for these tests."""


import pytest

from offline.agri_knowledge.extraction import ResearchPage, _html, _pdf, _remove_repeat_margins


def test_article_extraction_limits_scope_and_preserves_original_hindi(tmp_path):
    path = tmp_path / "fixture.html"
    path.write_text("""
        <html lang="hi"><head><meta property="og:title" content="मिट्टी की जाँच"></head>
        <body><nav>Navigation cannot appear</nav><article>
        <h2>मृदा नमूना</h2><p>मिट्टी की जाँच करें। मात्रा&nbsp;15 kg/ha है।</p>
        <script>Script text cannot appear</script><table><tr><td>pH 7.5</td></tr></table>
        </article><footer>Footer cannot appear</footer></body></html>
    """)
    row, = _html(path)
    assert row.physical_page is None and row.printed_label is None
    assert row.headings == ("मिट्टी की जाँच", "मृदा नमूना")
    assert "मात्रा\u00a015 kg/ha" in row.original_text
    assert "मात्रा 15 kg/ha" in row.normalized_text
    assert "pH 7.5" in row.normalized_text and row.issues == ("table_cells_not_reconstructed",)
    assert "cannot appear" not in row.original_text


def test_html_without_reliable_article_marks_missing_section(tmp_path):
    path = tmp_path / "fixture.html"
    path.write_text("<body><nav>Fixture menu</nav><div>Unidentified body</div></body>")
    row, = _html(path)
    assert row.normalized_text == "" and row.issues == ("missing_article_section",)


def test_repeat_margins_remove_only_verified_running_titles():
    title = "Synthetic Manual for Research"
    raw = f"{title}\nA numerical record: 15 kg/ha.\nMarker in the body.\nWarning: Do not spray."
    page = ResearchPage(physical_page=1, original_text=raw, normalized_text=raw)
    cleaned = _remove_repeat_margins((page, page, page), title)
    assert title in cleaned[0].original_text and title not in cleaned[0].normalized_text
    assert "Warning: Do not spray." in cleaned[0].normalized_text


def test_pdf_extracts_physical_page_labels_heading_text_and_empty_page(tmp_path):
    pdf = pytest.importorskip("pypdf")
    from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

    writer = pdf.PdfWriter()
    first = writer.add_blank_page(width=240, height=200)
    writer.add_blank_page(width=240, height=200)
    first[NameObject("/Resources")] = DictionaryObject({NameObject("/Font"): DictionaryObject({
        NameObject("/F1"): DictionaryObject({NameObject("/Type"): NameObject("/Font"),
                                              NameObject("/Subtype"): NameObject("/Type1"),
                                              NameObject("/BaseFont"): NameObject("/Helvetica")}),
    })})
    content = DecodedStreamObject()
    content.set_data(b"BT /F1 10 Tf 20 160 Td (Synthetic PDF: Do not mix. 15 kg/ha.) Tj ET")
    first[NameObject("/Contents")] = writer._add_object(content)
    writer.add_outline_item(title="Synthetic safety section", page_number=0)
    writer.set_page_label(0, 1, style=pdf.constants.PageLabelStyle.LOWERCASE_ROMAN, prefix="test-")
    path = tmp_path / "fixture.pdf"
    writer.write(path)
    a, b = _pdf(path, "Synthetic Manual")
    assert a.physical_page == 1 and a.printed_label == "test-i"
    assert a.headings == ("Synthetic safety section",)
    assert "Do not mix. 15 kg/ha." in a.normalized_text
    assert b.physical_page == 2 and b.printed_label == "test-ii"
    assert b.issues == ("empty_page",)
