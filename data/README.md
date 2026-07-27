# 训练数据

`raw/` 保留用户提供的原始 xlsx；该文件不在生成过程中被修改。运行 `scripts/build-training-data.ps1 -SourceWorkbook <xlsx>` 后，会基于指定源工作簿的 `RawData` 工作表（若不存在则使用第一个数据工作表）生成本目录的 CSV、SQLite、200 行固定抽样实验数据与建表 SQL。

如果 Windows 当前会话无法启动 Excel 自动化，可使用同目录的 `build-training-data.py --source <xlsx>` 作为等价的 openpyxl 后备构建器；它生成相同的数据产品与清单。

运行 `scripts/verify-training-data.ps1` 可复核源文件哈希、行列数量、SQLite 辅助表/索引及实验数据数量；结果写入 `reports/data-validation.md`。
