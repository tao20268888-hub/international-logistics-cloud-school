# 训练数据

`raw/` 保留用户提供的原始 xlsx；该文件不在生成过程中被修改。运行 `scripts/build-training-data.ps1` 后，会基于其中的 `RawData` 工作表生成本目录的 CSV、SQLite、200 行固定抽样实验数据与建表 SQL。

运行 `scripts/verify-training-data.ps1` 可复核源文件哈希、行列数量、SQLite 辅助表/索引及实验数据数量；结果写入 `reports/data-validation.md`。
