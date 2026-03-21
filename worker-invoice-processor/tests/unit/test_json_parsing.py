from src.utils.json_parsing import parse_llm_output


class TestParseLlmOutput:
    def test_parses_json_code_block(self) -> None:
        raw = '```json\n{"key": "value"}\n```'
        result = parse_llm_output(raw)
        assert result == {"key": "value"}

    def test_parses_triple_quote_code_block(self) -> None:
        raw = "'''json\n{\"key\": \"value\"}\n'''"
        result = parse_llm_output(raw)
        assert result == {"key": "value"}

    def test_parses_raw_json_without_fences(self) -> None:
        raw = '{"invoice": "INV-001", "total": 100.50}'
        result = parse_llm_output(raw)
        assert result == {"invoice": "INV-001", "total": 100.50}

    def test_handles_trailing_commas_via_json5(self) -> None:
        raw = '```json\n{"a": 1, "b": 2,}\n```'
        result = parse_llm_output(raw)
        assert result == {"a": 1, "b": 2}

    def test_handles_case_insensitive_json_label(self) -> None:
        raw = '```JSON\n{"key": "value"}\n```'
        result = parse_llm_output(raw)
        assert result == {"key": "value"}

    def test_returns_empty_dict_on_invalid_json(self) -> None:
        raw = "This is not JSON at all"
        result = parse_llm_output(raw)
        assert result == {}

    def test_returns_empty_dict_on_empty_string(self) -> None:
        result = parse_llm_output("")
        assert result == {}

    def test_parses_nested_structure(self) -> None:
        raw = (
            '```json\n{"Invoice Information": '
            '{"number": "001", "date": "2025-01-01"}, '
            '"line_items": [{"qty": 1}]}\n```'
        )
        result = parse_llm_output(raw)
        assert result["Invoice Information"]["number"] == "001"
        assert len(result["line_items"]) == 1

    def test_handles_whitespace_around_fences(self) -> None:
        raw = "  \n ```json  \n  {\"key\": \"value\"}  \n ```  \n  "
        result = parse_llm_output(raw)
        assert result == {"key": "value"}
