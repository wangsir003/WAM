# 文档管理规则

## 📁 文档目录结构

所有 Markdown 文档统一存放在 `docs/` 目录下，保持项目根目录整洁。

## 📝 规则说明

### 1. 文档存放位置

- ✅ **所有 `.md` 文档** → `docs/` 目录
- ✅ **README.md** → 保留在根目录（项目入口文档）
- ❌ **其他 `.md` 文件** → 不要放在根目录

### 2. 文档分类

```
docs/
├── 架构设计类/
│   ├── PROJECT_TYPE_SYSTEM.md          # 项目类型系统架构
│   └── ...
├── 功能说明类/
│   ├── FEATURE_PROJECT_TYPE.md         # 功能特性说明
│   └── ...
├── 实现总结类/
│   ├── IMPLEMENTATION_SUMMARY.md       # 实现总结
│   ├── IMPLEMENTATION_CHECKLIST.md     # 实现清单
│   ├── VERIFICATION_REPORT.md          # 验证报告
│   ├── FINAL_DELIVERY_REPORT.md        # 最终交付报告
│   └── ...
├── 使用指南类/
│   ├── QUICK_START.md                  # 快速开始
│   ├── README_UPDATE_GUIDE.md          # README 更新指南
│   └── ...
└── 其他/
    └── ...
```

### 3. 新建文档规则

**创建新文档时，必须遵循以下规则：**

```bash
# ✅ 正确：在 docs/ 目录下创建
docs/NEW_FEATURE.md

# ❌ 错误：在根目录创建
NEW_FEATURE.md
```

### 4. 文档命名规范

- 使用 **大写字母 + 下划线** 命名：`PROJECT_TYPE_SYSTEM.md`
- 名称要**简洁明确**，能体现文档内容
- 避免使用中文文件名
- 多个单词用下划线分隔

### 5. 文档引用规则

**在代码或其他文档中引用文档时：**

```markdown
# ✅ 正确：使用相对路径
查看 [架构文档](docs/PROJECT_TYPE_SYSTEM.md)
查看 [快速开始](docs/QUICK_START.md)

# ❌ 错误：直接引用根目录
查看 [架构文档](PROJECT_TYPE_SYSTEM.md)
```

### 6. README.md 特殊规则

**README.md 是唯一可以放在根目录的 Markdown 文件**

- 作为项目入口文档
- 提供项目概览
- 包含快速开始指引
- 链接到 `docs/` 目录下的详细文档

示例：
```markdown
# WAM

## 📚 文档

- [快速开始](docs/QUICK_START.md)
- [架构设计](docs/PROJECT_TYPE_SYSTEM.md)
- [功能说明](docs/FEATURE_PROJECT_TYPE.md)
```

### 7. CHANGELOG.md 位置

- **CHANGELOG.md** → 放在根目录
- 作为版本变更记录，方便用户快速查看
- 是 GitHub/GitLab 等平台的标准实践

## 🔧 迁移指南

### 如果在根目录创建了 `.md` 文档

```bash
# 1. 移动到 docs/ 目录
mv YOUR_DOC.md docs/

# 2. 更新所有引用该文档的链接
# 将 YOUR_DOC.md 改为 docs/YOUR_DOC.md
```

### 批量检查

```bash
# 列出根目录下的所有 .md 文件（排除 README.md 和 CHANGELOG.md）
ls *.md | grep -v "README.md" | grep -v "CHANGELOG.md"

# 如果有输出，说明有文档需要移动到 docs/
```

## ✅ 检查清单

在提交代码前，请检查：

- [ ] 所有新建的 `.md` 文档都在 `docs/` 目录下
- [ ] 根目录只有 `README.md` 和 `CHANGELOG.md`
- [ ] 文档引用路径正确（使用 `docs/` 前缀）
- [ ] 文档命名符合规范（大写 + 下划线）

## 🚫 常见错误

### 错误 1：在根目录创建文档
```bash
# ❌ 错误
touch FEATURE.md

# ✅ 正确
touch docs/FEATURE.md
```

### 错误 2：引用路径错误
```markdown
# ❌ 错误
[查看文档](FEATURE.md)

# ✅ 正确
[查看文档](docs/FEATURE.md)
```

### 错误 3：使用中文文件名
```bash
# ❌ 错误
touch docs/功能说明.md

# ✅ 正确
touch docs/FEATURE_DESCRIPTION.md
```

## 📝 文档模板

创建新文档时，建议使用以下模板：

```markdown
# 文档标题

## 概述

简要说明文档内容...

## 目录

- [章节1](#章节1)
- [章节2](#章节2)

## 章节1

内容...

## 章节2

内容...

---

**更新时间**: YYYY-MM-DD
**作者**: Your Name
```

## 🔄 自动化

### Git Hook（可选）

可以添加 pre-commit hook 自动检查：

```bash
# .git/hooks/pre-commit

#!/bin/bash
# 检查根目录是否有多余的 .md 文件

extra_md=$(ls *.md 2>/dev/null | grep -v "README.md" | grep -v "CHANGELOG.md")

if [ ! -z "$extra_md" ]; then
    echo "错误：根目录下有不应该存在的 .md 文件："
    echo "$extra_md"
    echo ""
    echo "请将它们移动到 docs/ 目录下"
    exit 1
fi
```

## 📌 总结

**核心原则：保持根目录整洁，所有文档集中管理**

- 📁 所有 `.md` 文档 → `docs/`
- 📄 只有 `README.md` 和 `CHANGELOG.md` 在根目录
- 🔗 引用文档时使用 `docs/` 前缀
- ✅ 提交前检查文档位置

---

**规则生效日期**: 2026-08-05  
**规则版本**: v1.0
