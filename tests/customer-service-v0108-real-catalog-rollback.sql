-- V0.10.8 CANDIDATE ONLY. Separate approval required for isolated Auth-Staging.
-- Existing source-pinned official-help drafts; no member data, real AI, publication, or endpoint.
-- Run as test owner once; any unexpected error must be followed by ROLLBACK in same session.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='45s';
SET LOCAL idle_in_transaction_session_timeout='60s';
CREATE SCHEMA cs_v0108_fixture;
REVOKE ALL ON SCHEMA cs_v0108_fixture FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE cs_v0108_fixture.payload(id int PRIMARY KEY CHECK(id=1),catalog text NOT NULL,evidence text NOT NULL);
CREATE TABLE cs_v0108_fixture.state(id int PRIMARY KEY CHECK(id=1),release_id text NOT NULL,generation bigint NOT NULL CHECK(generation>0),revision bigint NOT NULL CHECK(revision>=0));
CREATE TABLE cs_v0108_fixture.actor(id text PRIMARY KEY,role text NOT NULL CHECK(role IN('admin','staff','member')),epoch int NOT NULL,active boolean NOT NULL);
CREATE TABLE cs_v0108_fixture.session(id text PRIMARY KEY,actor_id text NOT NULL REFERENCES cs_v0108_fixture.actor(id),epoch int NOT NULL,aal int NOT NULL CHECK(aal IN(1,2)),active boolean NOT NULL,expires_at timestamptz NOT NULL);
CREATE TABLE cs_v0108_fixture.source(path text PRIMARY KEY,blob text NOT NULL CHECK(blob ~ '^[0-9a-f]{40}$'),fingerprint text NOT NULL UNIQUE CHECK(fingerprint ~ '^[0-9a-f]{64}$'),byte_count bigint NOT NULL CHECK(byte_count>0),ranges jsonb NOT NULL,UNIQUE(path,fingerprint));
CREATE TABLE cs_v0108_fixture.retired(fingerprint text PRIMARY KEY REFERENCES cs_v0108_fixture.source(fingerprint));
CREATE TABLE cs_v0108_fixture.draft(id text PRIMARY KEY,category text NOT NULL,body jsonb NOT NULL,source_path text NOT NULL,source_fingerprint text NOT NULL,source_ref jsonb NOT NULL,generation bigint NOT NULL,author text NOT NULL REFERENCES cs_v0108_fixture.actor(id),state text NOT NULL CHECK(state='draft'),publication_allowed boolean NOT NULL CHECK(NOT publication_allowed),review_required boolean NOT NULL CHECK(review_required),FOREIGN KEY(source_path,source_fingerprint) REFERENCES cs_v0108_fixture.source(path,fingerprint));
CREATE TABLE cs_v0108_fixture.receipt(digest text PRIMARY KEY,generation bigint NOT NULL,article_count int NOT NULL CHECK(article_count=24),actor text NOT NULL REFERENCES cs_v0108_fixture.actor(id));
CREATE TABLE cs_v0108_fixture.audit(revision bigint PRIMARY KEY,digest text NOT NULL REFERENCES cs_v0108_fixture.receipt(digest),actor text NOT NULL REFERENCES cs_v0108_fixture.actor(id),action text NOT NULL CHECK(action='draft-import'),article_count int NOT NULL CHECK(article_count=24));
DO $$DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['payload','state','actor','session','source','retired','draft','receipt','audit'] LOOP
  EXECUTE format('ALTER TABLE cs_v0108_fixture.%I ENABLE ROW LEVEL SECURITY',t);
 END LOOP;
END$$;
REVOKE ALL ON ALL TABLES IN SCHEMA cs_v0108_fixture FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION cs_v0108_fixture.immutable() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN RAISE SQLSTATE 'P1082' USING MESSAGE='immutable fixture'; END$$;
CREATE TRIGGER payload_immutable BEFORE UPDATE OR DELETE ON cs_v0108_fixture.payload FOR EACH ROW EXECUTE FUNCTION cs_v0108_fixture.immutable();
CREATE TRIGGER source_immutable BEFORE UPDATE OR DELETE ON cs_v0108_fixture.source FOR EACH ROW EXECUTE FUNCTION cs_v0108_fixture.immutable();
CREATE TRIGGER retired_immutable BEFORE UPDATE OR DELETE ON cs_v0108_fixture.retired FOR EACH ROW EXECUTE FUNCTION cs_v0108_fixture.immutable();
CREATE TRIGGER draft_immutable BEFORE UPDATE OR DELETE ON cs_v0108_fixture.draft FOR EACH ROW EXECUTE FUNCTION cs_v0108_fixture.immutable();
CREATE TRIGGER receipt_immutable BEFORE UPDATE OR DELETE ON cs_v0108_fixture.receipt FOR EACH ROW EXECUTE FUNCTION cs_v0108_fixture.immutable();
CREATE TRIGGER audit_immutable BEFORE UPDATE OR DELETE ON cs_v0108_fixture.audit FOR EACH ROW EXECUTE FUNCTION cs_v0108_fixture.immutable();
CREATE FUNCTION cs_v0108_fixture.expect(ok boolean,label text) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAILED: %',label; END IF; RAISE NOTICE 'PASS: %',label; END$$;
INSERT INTO cs_v0108_fixture.payload VALUES (1,$cs0108${
  "schema_version": 1,
  "mode": "draft-only",
  "source_commit": "50febe9d891888988039a30d3260ee438db84b0f",
  "prior_catalog_blob": "cc1fd355a98064fb868d2739fb41f5f26b8015df",
  "verification": "Pinned repository source evidence, not deployed browser acceptance. Translations are draft, not independently reviewed. Never load into member retrieval.",
  "articles": [
    {
      "id": "personal-transactions",
      "category": "Transactions",
      "state": "draft",
      "publication_allowed": false,
      "review_required": true,
      "validation": "source-markup-only",
      "source": {
        "commit": "50febe9d891888988039a30d3260ee438db84b0f",
        "path": "app.html",
        "git_blob": "a9278b3e7815f0fae9c799d7a4a3834e642123d8",
        "line_start": 11403,
        "line_end": 11423,
        "anchors": [
          "Add Transaction",
          "History",
          "Manage",
          "From Account",
          "To Account"
        ]
      },
      "content": {
        "en": {
          "title": "Transactions navigation",
          "answer": "The Transactions source defines Add Transaction, History and Manage. Add Transaction includes a date, type, category and account/amount fields. History is for reviewing records; Manage is for categories and preferences."
        },
        "zh": {
          "title": "交易记录导航",
          "answer": "Transactions 源码包含 Add Transaction、History 和 Manage。添加交易表单包含日期、类型、分类及账户与金额字段。History 用于查看记录，Manage 用于分类及偏好管理。"
        },
        "my": {
          "title": "ငွေစာရင်း မီနူး",
          "answer": "Transactions စာမျက်နှာ၏ ကုဒ်တွင် Add Transaction၊ History နှင့် Manage ပါဝင်သည်။ ငွေစာရင်းအသစ်တွင် ရက်စွဲ၊ အမျိုးအစား၊ ကဏ္ဍ၊ အကောင့်နှင့် ငွေပမာဏ နေရာများ ပါဝင်သည်။ History သည် မှတ်တမ်းကြည့်ရန်၊ Manage သည် ကဏ္ဍနှင့် စိတ်ကြိုက်သတ်မှတ်ချက်များအတွက် ဖြစ်သည်။"
        }
      }
    },
    {
      "id": "personal-history",
      "category": "Transactions",
      "state": "draft",
      "publication_allowed": false,
      "review_required": true,
      "validation": "source-markup-only",
      "source": {
        "commit": "50febe9d891888988039a30d3260ee438db84b0f",
        "path": "app.html",
        "git_blob": "a9278b3e7815f0fae9c799d7a4a3834e642123d8",
        "line_start": 11448,
        "line_end": 11455,
        "anchors": [
          "History",
          "Search",
          "Clear Filters",
          "Export CSV"
        ]
      },
      "content": {
        "en": {
          "title": "Transaction history",
          "answer": "The History source includes search, Type, Transaction, Category and Account filters, Clear Filters and Export CSV. Actual filter combinations and export output still require browser verification."
        },
        "zh": {
          "title": "交易历史",
          "answer": "History 源码包含搜索、Type、Transaction、Category、Account 筛选，以及 Clear Filters 和 Export CSV。实际筛选组合和导出结果仍需浏览器核实。"
        },
        "my": {
          "title": "ငွေစာရင်း မှတ်တမ်း",
          "answer": "History ကုဒ်တွင် ရှာဖွေမှု၊ Type၊ Transaction၊ Category၊ Account စစ်ထုတ်မှုများ၊ Clear Filters နှင့် Export CSV ပါဝင်သည်။ စစ်ထုတ်မှု ပေါင်းစပ်ပုံနှင့် ထုတ်ယူရလဒ်ကို ဘရောက်ဇာတွင် ထပ်မံစစ်ဆေးရန် လိုသည်။"
        }
      }
    },
    {
      "id": "personal-budget",
      "category": "Budget",
      "state": "draft",
      "publication_allowed": false,
      "review_required": true,
      "validation": "source-markup-only",
      "source": {
        "commit": "50febe9d891888988039a30d3260ee438db84b0f",
        "path": "app.html",
        "git_blob": "a9278b3e7815f0fae9c799d7a4a3834e642123d8",
        "line_start": 11082,
        "line_end": 11140,
        "anchors": [
          "Monthly Budget",
          "Category Budgets",
          "Personal Budgets",
          "Income allocation"
        ]
      },
      "content": {
        "en": {
          "title": "Budget overview",
          "answer": "Budget source shows monthly spending target, spent, remaining, utilization and income allocation. It separates Category Budgets and Personal Budgets. The Monthly Budget text describes Individual Expense only; verify current calculations before answering exact totals."
        },
        "zh": {
          "title": "预算概览",
          "answer": "Budget 源码包含月度目标、已消费、剩余、使用率及收入分配，并区分 Category Budgets 与 Personal Budgets。Monthly Budget 文案限定 Individual Expense；精确计算仍需运行核实。"
        },
        "my": {
          "title": "အသုံးစရိတ် ဘတ်ဂျက်",
          "answer": "Budget ကုဒ်တွင် လစဉ်သုံးစွဲရန် ရည်မှန်းချက်၊ သုံးပြီးငွေ၊ ကျန်ငွေ၊ အသုံးပြုမှုအချိုးနှင့် ဝင်ငွေခွဲဝေမှု ပါဝင်သည်။ Category Budgets နှင့် Personal Budgets သီးခြားရှိသည်။ Monthly Budget စာသားသည် Individual Expense အတွက်သာ ဖြစ်ကြောင်း ဖော်ပြသည်။ တွက်ချက်ရလဒ်ကို လက်တွေ့စစ်ဆေးရန် လိုသည်။"
        }
      }
    },
    {
      "id": "personal-investment",
      "category": "Investment",
      "state": "draft",
      "publication_allowed": false,
      "review_required": true,
      "validation": "source-markup-only",
      "source": {
        "commit": "50febe9d891888988039a30d3260ee438db84b0f",
        "path": "app.html",
        "git_blob": "a9278b3e7815f0fae9c799d7a4a3834e642123d8",
        "line_start": 11695,
        "line_end": 11710,
        "anchors": [
          "Investment Center",
          "Add Investment",
          "Portfolio",
          "Manage Projects",
          "Live Prices",
          "Manage Types & Assets"
        ]
      },
      "content": {
        "en": {
          "title": "Investment Center",
          "answer": "Investment Center source includes Add Investment, Overview, Portfolio, Manage Projects and Live Prices. My Investments links to Manage Types & Assets; the source describes investment type and asset setup. This is a feature description, not an investment recommendation."
        },
        "zh": {
          "title": "投资中心",
          "answer": "Investment Center 源码包含 Add Investment、Overview、Portfolio、Manage Projects 和 Live Prices。My Investments 提供 Manage Types & Assets 入口，源码描述投资类型及资产设置。这是功能说明，不是投资建议。"
        },
        "my": {
          "title": "ရင်းနှီးမြှုပ်နှံမှု စင်တာ",
          "answer": "Investment Center ကုဒ်တွင် Add Investment၊ Overview၊ Portfolio၊ Manage Projects နှင့် Live Prices ပါဝင်သည်။ My Investments တွင် Manage Types & Assets သို့ ဝင်ရောက်နိုင်သည့် အစိတ်အပိုင်းရှိသည်။ ဤအချက်သည် လုပ်ဆောင်ချက်ဖော်ပြချက်သာဖြစ်ပြီး ရင်းနှီးမြှုပ်နှံရန် အကြံပြုချက်မဟုတ်ပါ။"
        }
      }
    },
    {
      "id": "personal-analyze",
      "category": "Analyze",
      "state": "draft",
      "publication_allowed": false,
      "review_required": true,
      "validation": "source-markup-only",
      "source": {
        "commit": "50febe9d891888988039a30d3260ee438db84b0f",
        "path": "app.html",
        "git_blob": "a9278b3e7815f0fae9c799d7a4a3834e642123d8",
        "line_start": 11460,
        "line_end": 11469,
        "anchors": [
          "Overview",
          "Financial Health",
          "Cash Flow",
          "Spending",
          "Net Worth",
          "Decision Center",
          "Wealth Rules"
        ]
      },
      "content": {
        "en": {
          "title": "Analyze sections",
          "answer": "The Analyze markup lists Overview, Financial Health, Cash Flow, Spending, Net Worth, Decision Center and Wealth Rules. Later scripts may change the visible navigation; do not promise an exact live layout before verification."
        },
        "zh": {
          "title": "财务分析分区",
          "answer": "Analyze 的 HTML 列出 Overview、Financial Health、Cash Flow、Spending、Net Worth、Decision Center 和 Wealth Rules。后续脚本可能调整可见导航，运行核实前不承诺实际布局。"
        },
        "my": {
          "title": "ငွေကြေး ဆန်းစစ်ချက် အပိုင်းများ",
          "answer": "Analyze HTML တွင် Overview၊ Financial Health၊ Cash Flow၊ Spending၊ Net Worth၊ Decision Center နှင့် Wealth Rules ပါဝင်သည်။ နောက်ဆက်တွဲ script များက မြင်ရသည့် မီနူးကို ပြောင်းနိုင်သဖြင့် လက်တွေ့ပုံစံကို အတည်မပြုရသေးပါ။"
        }
      }
    },
    {
      "id": "personal-report",
      "category": "Report",
      "state": "draft",
      "publication_allowed": false,
      "review_required": true,
      "validation": "source-markup-only",
      "source": {
        "commit": "50febe9d891888988039a30d3260ee438db84b0f",
        "path": "app.html",
        "git_blob": "a9278b3e7815f0fae9c799d7a4a3834e642123d8",
        "line_start": 33728,
        "line_end": 33728,
        "anchors": [
          "Export Image",
          "Export PDF"
        ]
      },
      "content": {
        "en": {
          "title": "Report export controls",
          "answer": "The report script creates Export Image and Export PDF buttons. Actual supported content selection, file generation and iPhone download behavior have not been verified in this knowledge review."
        },
        "zh": {
          "title": "报表导出控件",
          "answer": "Report 脚本创建 Export Image 和 Export PDF 按钮。本轮知识核查未验证内容选择、文件生成或 iPhone 下载行为。"
        },
        "my": {
          "title": "အစီရင်ခံစာ ထုတ်ယူရန် ခလုတ်များ",
          "answer": "Report script တွင် Export Image နှင့် Export PDF ခလုတ်များ ဖန်တီးထားသည်။ ထုတ်ယူမည့် အကြောင်းအရာ ရွေးချယ်မှု၊ ဖိုင်ဖန်တီးမှုနှင့် iPhone တွင် ဒေါင်းလုဒ်လုပ်ပုံကို ယခု စစ်ဆေးမှုတွင် အတည်မပြုရသေးပါ။"
        }
      }
    },
    {
      "id": "personal-future",
      "category": "Future Assets",
      "state": "draft",
      "publication_allowed": false,
      "review_required": true,
      "validation": "source-markup-only",
      "source": {
        "commit": "50febe9d891888988039a30d3260ee438db84b0f",
        "path": "app.html",
        "git_blob": "a9278b3e7815f0fae9c799d7a4a3834e642123d8",
        "line_start": 11048,
        "line_end": 11048,
        "anchors": [
          "Future Assets",
          "data-more-page=\"forecast\""
        ]
      },
      "content": {
        "en": {
          "title": "Future Assets entry",
          "answer": "The navigation markup contains a Future Assets menu item linked to the forecast page. Its current planning controls and Budget linkage need separate runtime verification."
        },
        "zh": {
          "title": "Future Assets 入口",
          "answer": "导航源码包含指向 forecast 页的 Future Assets 菜单项。实际规划控件和 Budget 联动需要单独运行核实。"
        },
        "my": {
          "title": "Future Assets ဝင်ပေါက်",
          "answer": "မီနူးကုဒ်တွင် forecast စာမျက်နှာနှင့် ချိတ်ထားသော Future Assets ပါဝင်သည်။ အစီအစဉ်သတ်မှတ်ချက်များနှင့် Budget ချိတ်ဆက်ပုံကို သီးခြားလက်တွေ့စစ်ဆေးရန် လိုသည်။"
        }
      }
    },
    {
      "id": "business-routing",
      "category": "Business Management",
      "state": "draft",
      "publication_allowed": false,
      "review_required": true,
      "validation": "source-markup-only",
      "source": {
        "commit": "50febe9d891888988039a30d3260ee438db84b0f",
        "path": "business.html",
        "git_blob": "dc0cab8d122b4ce68ef56e49bfb2e4ad54437b0c",
        "line_start": 1,
        "line_end": 2,
        "anchors": [
          "Business V2 demo",
          "Existing Business",
          "Demo only"
        ]
      },
      "content": {
        "en": {
          "title": "Business demo versus existing workspace",
          "answer": "The Business entry source distinguishes the Business V2 demo from Existing Business at /business-legacy.html. The demo is not a live accounting workspace. Do not enter real information into a demo."
        },
        "zh": {
          "title": "Business 演示版与现有工作区",
          "answer": "Business 入口源码区分 Business V2 演示版与 /business-legacy.html 的 Existing Business。演示版不是实际经营记账工作区，请勿在演示版输入真实信息。"
        },
        "my": {
          "title": "Business စမ်းသပ်ပုံစံနှင့် ရှိပြီးသား လုပ်ငန်းခွင်",
          "answer": "Business ဝင်ပေါက် ကုဒ်တွင် Business V2 demo နှင့် /business-legacy.html ရှိ Existing Business ကို ခွဲထားသည်။ Demo သည် လက်တွေ့စာရင်းကိုင်လုပ်ငန်းခွင် မဟုတ်ပါ။ Demo တွင် အချက်အလက်အစစ် မထည့်ပါနှင့်။"
        }
      }
    },
    {
      "id": "business-orders",
      "category": "Business Management",
      "state": "draft",
      "publication_allowed": false,
      "review_required": true,
      "validation": "source-markup-only",
      "source": {
        "commit": "50febe9d891888988039a30d3260ee438db84b0f",
        "path": "business-legacy.html",
        "git_blob": "eb1ff3646f3bc67beba9495db9934866be8c27a6",
        "line_start": 143,
        "line_end": 154,
        "anchors": [
          "Purchase Orders",
          "Draft → Confirmed → Completed",
          "Inventory changes only when an order is completed",
          "Sales Orders",
          "Quotes &"
        ]
      },
      "content": {
        "en": {
          "title": "Existing Business order states",
          "answer": "Existing Business markup describes purchase orders as Draft → Confirmed → Completed and says stock changes only on completion. Sales orders are prepared before outgoing goods are completed; accepted quotes can be converted into Draft Sales Orders. Actual posting behavior needs runtime verification."
        },
        "zh": {
          "title": "旧版 Business 订单状态",
          "answer": "旧版 Business 文案描述采购订单 Draft → Confirmed → Completed，并说明完成时才改变库存。销售订单先准备、货物实际出库时完成；已接受报价可转为 Draft Sales Orders。真实入账行为仍需运行核实。"
        },
        "my": {
          "title": "ရှိပြီးသား Business အော်ဒါ အခြေအနေများ",
          "answer": "ရှိပြီးသား Business စာသားတွင် အဝယ်အော်ဒါကို Draft → Confirmed → Completed ဟု ဖော်ပြပြီး Completed ဖြစ်မှ စတော့ပြောင်းသည်ဟု ဆိုထားသည်။ အရောင်းအော်ဒါကို ကြိုတင်ပြင်ဆင်ပြီး ကုန်ပစ္စည်းထွက်ချိန်တွင် အပြီးသတ်သည်။ လက်ခံပြီး ကိုးကားဈေးနှုန်းများကို Draft Sales Orders သို့ ပြောင်းနိုင်ကြောင်း ဖော်ပြထားသည်။ လက်တွေ့စာရင်းသွင်းပုံကို ထပ်စစ်ရန် လိုသည်။"
        }
      }
    },
    {
      "id": "business-stock",
      "category": "Business Management",
      "state": "draft",
      "publication_allowed": false,
      "review_required": true,
      "validation": "source-markup-only",
      "source": {
        "commit": "50febe9d891888988039a30d3260ee438db84b0f",
        "path": "business-legacy.html",
        "git_blob": "eb1ff3646f3bc67beba9495db9934866be8c27a6",
        "line_start": 138,
        "line_end": 158,
        "anchors": [
          "Products & Inventory",
          "Opening stock + purchases",
          "Stocktake",
          "Batch adjustment",
          "CSV import"
        ]
      },
      "content": {
        "en": {
          "title": "Existing Business inventory",
          "answer": "Existing Business source describes opening stock plus purchases minus sales as current stock. It includes Add product, Stocktake, Batch adjustment and CSV import controls. Do not infer actual stock accuracy or import validation from markup alone."
        },
        "zh": {
          "title": "旧版 Business 库存",
          "answer": "旧版 Business 源码描述期初库存加采购减销售为当前库存，并包含 Add product、Stocktake、Batch adjustment、CSV import 控件。仅凭 HTML 不能确认实际库存准确性或导入校验。"
        },
        "my": {
          "title": "ရှိပြီးသား Business စတော့",
          "answer": "ရှိပြီးသား Business ကုဒ်တွင် အစပိုင်းစတော့ + အဝယ် − အရောင်း = လက်ရှိစတော့ ဟု ဖော်ပြထားသည်။ Add product၊ Stocktake၊ Batch adjustment နှင့် CSV import ပါဝင်သည်။ HTML တစ်ခုတည်းဖြင့် စတော့တိကျမှုနှင့် ဖိုင်သွင်းစစ်ဆေးမှုကို အတည်မပြုနိုင်ပါ။"
        }
      }
    },
    {
      "id": "business-money",
      "category": "Business Management",
      "state": "draft",
      "publication_allowed": false,
      "review_required": true,
      "validation": "source-markup-only",
      "source": {
        "commit": "50febe9d891888988039a30d3260ee438db84b0f",
        "path": "business-legacy.html",
        "git_blob": "eb1ff3646f3bc67beba9495db9934866be8c27a6",
        "line_start": 165,
        "line_end": 174,
        "anchors": [
          "Money & Outstanding",
          "customer receivables",
          "supplier payables",
          "Suppliers & Customers",
          "Business Accounts"
        ]
      },
      "content": {
        "en": {
          "title": "Existing Business money and partners",
          "answer": "Existing Business markup groups expenses, customer receivables and supplier payables under Money & Outstanding. Suppliers & Customers lists business partners; Business Accounts describes cash, bank and wallet balances for business use."
        },
        "zh": {
          "title": "旧版 Business 资金与往来",
          "answer": "旧版 Business 文案将经营支出、客户应收款和供应商应付款归入 Money & Outstanding；Suppliers & Customers 用于业务往来方，Business Accounts 描述经营用途的现金、银行及钱包余额。"
        },
        "my": {
          "title": "ရှိပြီးသား Business ငွေကြေးနှင့် မိတ်ဖက်များ",
          "answer": "ရှိပြီးသား Business စာသားတွင် အသုံးစရိတ်၊ ဖောက်သည်ထံမှ ရရန်ငွေ၊ ပေးသွင်းသူထံ ပေးရန်ငွေကို Money & Outstanding အောက်တွင် ဖော်ပြသည်။ Suppliers & Customers တွင် လုပ်ငန်းမိတ်ဖက်များ၊ Business Accounts တွင် လုပ်ငန်းသုံး ငွေသား၊ ဘဏ်နှင့် ပိုက်ဆံအိတ် လက်ကျန်များကို ဖော်ပြထားသည်။"
        }
      }
    },
    {
      "id": "business-v2-concept",
      "category": "Business Management",
      "state": "draft",
      "publication_allowed": false,
      "review_required": true,
      "validation": "source-markup-only",
      "source": {
        "commit": "50febe9d891888988039a30d3260ee438db84b0f",
        "path": "business-v2/index.html",
        "git_blob": "83e94423df2035604582c9f2bb0f3ae98974f62c",
        "line_start": 9,
        "line_end": 11,
        "anchors": [
          "Concept only",
          "No business accounts or live accounting services",
          "All amounts are fictional",
          "Planned features"
        ]
      },
      "content": {
        "en": {
          "title": "Business V2 concept limitations",
          "answer": "The Business V2 page explicitly labels itself a concept, with fictional amounts and planned features. It says no business accounts or live accounting services are available there."
        },
        "zh": {
          "title": "Business V2 概念版限制",
          "answer": "Business V2 页面明确标记为概念版，金额为虚构示例，功能为规划内容。页面明确说明这里没有真实经营账户或在线记账服务。"
        },
        "my": {
          "title": "Business V2 အယူအဆ စမ်းသပ်ပုံစံ၏ ကန့်သတ်ချက်များ",
          "answer": "Business V2 စာမျက်နှာတွင် အယူအဆ စမ်းသပ်ပုံစံ၊ စိတ်ကူးယဉ် ငွေပမာဏများနှင့် စီစဉ်ထားသော လုပ်ဆောင်ချက်များဟု ဖော်ပြထားသည်။ အမှန်တကယ် လုပ်ငန်းအကောင့် သို့မဟုတ် အွန်လိုင်းစာရင်းကိုင် ဝန်ဆောင်မှု မရှိကြောင်း ရှင်းလင်းဖော်ပြထားသည်။"
        }
      }
    },
    {
      "id": "personal-accounts",
      "category": "Accounts & Security",
      "state": "draft",
      "publication_allowed": false,
      "review_required": true,
      "validation": "source-markup-only",
      "source": {
        "commit": "50febe9d891888988039a30d3260ee438db84b0f",
        "path": "app.html",
        "git_blob": "a9278b3e7815f0fae9c799d7a4a3834e642123d8",
        "line_start": 13005,
        "line_end": 13028,
        "anchors": [
          "Accounts &amp; Categories",
          "New accounts appear in transaction selectors immediately",
          "Add Account"
        ]
      },
      "content": {
        "en": {
          "title": "Account management",
          "answer": "Accounts & Categories has separate account and transaction category sections. The source offers Add Account and describes new accounts appearing in transaction selectors. Verify the current save and selector behavior before confirming a successful addition."
        },
        "zh": {
          "title": "账户管理",
          "answer": "Accounts & Categories 将账户和交易分类分区管理，源码包含 Add Account，并说明新账户会出现在交易选择器中。实际保存及选择器同步行为仍需运行核实。"
        },
        "my": {
          "title": "အကောင့် စီမံမှု",
          "answer": "Accounts & Categories တွင် အကောင့်နှင့် ငွေစာရင်းကဏ္ဍများကို သီးခြား စီမံထားသည်။ Add Account ပါဝင်ပြီး အကောင့်အသစ်ကို ငွေစာရင်းရွေးချယ်မှုတွင် ပြသမည်ဟု ဖော်ပြထားသည်။ သိမ်းဆည်းမှုနှင့် ရွေးချယ်မှုကို လက်တွေ့စစ်ဆေးရန် လိုသည်။"
        }
      }
    },
    {
      "id": "access-registration",
      "category": "Accounts & Security",
      "state": "draft",
      "publication_allowed": false,
      "review_required": true,
      "validation": "source-markup-only",
      "source": {
        "commit": "50febe9d891888988039a30d3260ee438db84b0f",
        "path": "register/index.html",
        "git_blob": "c500207084e3dad6a880866a56f5f1f61a48423f",
        "line_start": 133,
        "line_end": 137,
        "anchors": [
          "Email registration",
          "Username registration",
          "Google sign-in"
        ]
      },
      "content": {
        "en": {
          "title": "Registration options",
          "answer": "The registration page describes email registration, username registration and Google sign-in. Use only the official access page and follow its current eligibility and verification requirements. Availability has not been tested in this review."
        },
        "zh": {
          "title": "注册方式",
          "answer": "注册页面列出邮箱注册、用户名注册及 Google 登录。请仅使用官方登录注册页面，并遵守当前使用资格和验证要求。本轮未实际测试各入口是否可用。"
        },
        "my": {
          "title": "အကောင့်ဖွင့်ရန် နည်းလမ်းများ",
          "answer": "အကောင့်ဖွင့် စာမျက်နှာတွင် အီးမေးလ်၊ အသုံးပြုသူအမည်နှင့် Google sign-in နည်းလမ်းများကို ဖော်ပြထားသည်။ တရားဝင် စာမျက်နှာကိုသာ အသုံးပြုပြီး သတ်မှတ်ချက်များနှင့် အတည်ပြုမှုကို လိုက်နာပါ။ ယခု စစ်ဆေးမှုတွင် အမှန်တကယ် အသုံးပြုနိုင်မှုကို မစမ်းသပ်ရသေးပါ။"
        }
      }
    },
    {
      "id": "access-email-recovery",
      "category": "Accounts & Security",
      "state": "draft",
      "publication_allowed": false,
      "review_required": true,
      "validation": "source-markup-only",
      "source": {
        "commit": "50febe9d891888988039a30d3260ee438db84b0f",
        "path": "login.html",
        "git_blob": "ded86fd85675b6e5fd8d75b286b58e3a505ad3b8",
        "line_start": 306,
        "line_end": 312,
        "anchors": [
          "password recovery link from your email",
          "Confirm new password",
          "Update Password",
          "Return to Sign In"
        ]
      },
      "content": {
        "en": {
          "title": "Email password recovery",
          "answer": "The password recovery form says it is available after opening an email recovery link. It has New password, Confirm new password, Update Password and Return to Sign In. Never share the recovery link or password with support. Email delivery and reset completion were not tested."
        },
        "zh": {
          "title": "邮箱密码恢复",
          "answer": "密码恢复表单说明需打开邮箱中的恢复链接后使用，包含新密码、确认新密码、Update Password 及 Return to Sign In。不要向客服提供恢复链接或密码。本轮未验证邮件送达及实际重置结果。"
        },
        "my": {
          "title": "အီးမေးလ်ဖြင့် စကားဝှက် ပြန်သတ်မှတ်ခြင်း",
          "answer": "စကားဝှက် ပြန်သတ်မှတ်ရန် ပုံစံကို အီးမေးလ်မှ ပြန်လည်ရယူရေး လင့်ခ် ဖွင့်ပြီးမှ အသုံးပြုနိုင်ကြောင်း ဖော်ပြထားသည်။ စကားဝှက်အသစ်၊ အတည်ပြုချက်၊ Update Password နှင့် Return to Sign In ပါဝင်သည်။ လင့်ခ်နှင့် စကားဝှက်ကို မျှဝေပါနှင့်။ အီးမေးလ်ပို့ဆောင်မှုနှင့် ပြန်သတ်မှတ်မှုကို မစမ်းသပ်ရသေးပါ။"
        }
      }
    },
    {
      "id": "access-two-step",
      "category": "Accounts & Security",
      "state": "draft",
      "publication_allowed": false,
      "review_required": true,
      "validation": "source-markup-only",
      "source": {
        "commit": "50febe9d891888988039a30d3260ee438db84b0f",
        "path": "login.html",
        "git_blob": "ded86fd85675b6e5fd8d75b286b58e3a505ad3b8",
        "line_start": 747,
        "line_end": 753,
        "anchors": [
          "Two-step verification",
          "six-digit code from your authenticator app",
          "Authenticator code",
          "Verify &amp; continue"
        ]
      },
      "content": {
        "en": {
          "title": "Two-step verification screen",
          "answer": "The two-step verification screen requests a six-digit authenticator code and offers Verify & continue or Use another account / Sign out. Enter a code only in the official verification screen, never in chat. This review did not exercise live authentication."
        },
        "zh": {
          "title": "两步验证界面",
          "answer": "两步验证界面要求输入验证器中的六位验证码，并提供 Verify & continue 或 Use another account / Sign out。验证码只能输入官方验证页面，不要发送到聊天。本轮未进行真实认证测试。"
        },
        "my": {
          "title": "အဆင့်နှစ်ဆင့် အတည်ပြုခြင်း",
          "answer": "အဆင့်နှစ်ဆင့် အတည်ပြုခြင်း စာမျက်နှာတွင် authenticator မှ ဂဏန်းခြောက်လုံးကုဒ်၊ Verify & continue နှင့် Use another account / Sign out ပါဝင်သည်။ ကုဒ်ကို တရားဝင် အတည်ပြုစာမျက်နှာတွင်သာ ထည့်ပါ။ ချတ်တွင် မပို့ပါနှင့်။ အမှန်တကယ် အတည်ပြုမှုကို မစမ်းသပ်ရသေးပါ။"
        }
      }
    },
    {
      "id": "security-boundary",
      "category": "Accounts & Security",
      "state": "draft",
      "publication_allowed": false,
      "review_required": true,
      "validation": "source-markup-only",
      "source": {
        "commit": "50febe9d891888988039a30d3260ee438db84b0f",
        "path": "security.html",
        "git_blob": "40d185fdfa2fe760e19512eebb99d79a877831fe",
        "line_start": 126,
        "line_end": 126,
        "anchors": [
          "not a bank or payment service",
          "Phone OTP sign-in is no longer offered",
          "does not collect a Google account password",
          "Do not bypass browser security warnings"
        ]
      },
      "content": {
        "en": {
          "title": "Account security boundaries",
          "answer": "The security policy describes MMHVAULT as a finance app rather than a bank or payment service. It says phone OTP sign-in is no longer offered, Google passwords are not collected by MMHVAULT, and browser security warnings must not be bypassed. Never disclose bank PINs, seed phrases or passwords to support."
        },
        "zh": {
          "title": "账户安全边界",
          "answer": "安全政策将 MMHVAULT 定义为财务应用而非银行或支付服务，说明不再提供手机 OTP 登录、不会收集 Google 账户密码，并要求不要绕过浏览器安全警告。请勿向客服提供银行 PIN、助记词或密码。"
        },
        "my": {
          "title": "အကောင့် လုံခြုံရေး ကန့်သတ်ချက်များ",
          "answer": "လုံခြုံရေး မူဝါဒတွင် MMHVAULT သည် ဘဏ် သို့မဟုတ် ငွေပေးချေမှု ဝန်ဆောင်မှု မဟုတ်ကြောင်း၊ ဖုန်း OTP sign-in မပေးတော့ကြောင်း၊ Google စကားဝှက် မစုဆောင်းကြောင်း ဖော်ပြထားသည်။ ဘရောက်ဇာ လုံခြုံရေး သတိပေးချက်ကို မကျော်ပါနှင့်။ PIN၊ seed phrase နှင့် စကားဝှက်များ မမျှဝေပါနှင့်။"
        }
      }
    },
    {
      "id": "settings-profile",
      "category": "Settings",
      "state": "draft",
      "publication_allowed": false,
      "review_required": true,
      "validation": "source-markup-only",
      "source": {
        "commit": "50febe9d891888988039a30d3260ee438db84b0f",
        "path": "app.html",
        "git_blob": "a9278b3e7815f0fae9c799d7a4a3834e642123d8",
        "line_start": 12847,
        "line_end": 12883,
        "anchors": [
          "Account Center",
          "Edit profile",
          "Display name",
          "Save changes",
          "Customer ID"
        ]
      },
      "content": {
        "en": {
          "title": "Profile settings",
          "answer": "Settings markup includes Account Center, Edit profile, Display name, Save changes and Customer ID. Profile photo controls also appear in the source. Later scripts may change the visible layout; actual profile saving has not been tested."
        },
        "zh": {
          "title": "个人资料设置",
          "answer": "Settings 源码包含 Account Center、Edit profile、Display name、Save changes 和 Customer ID，也包含头像控件。后续脚本可能改变布局，实际资料保存尚未测试。"
        },
        "my": {
          "title": "ကိုယ်ရေးအချက်အလက် သတ်မှတ်ချက်",
          "answer": "Settings ကုဒ်တွင် Account Center၊ Edit profile၊ Display name၊ Save changes နှင့် Customer ID ပါဝင်သည်။ ပရိုဖိုင်ပုံ ထိန်းချုပ်မှုလည်း ပါဝင်သည်။ နောက်ဆက်တွဲ script များက ပုံစံကို ပြောင်းနိုင်ပြီး သိမ်းဆည်းမှုကို မစမ်းသပ်ရသေးပါ။"
        }
      }
    },
    {
      "id": "cashflow-period",
      "category": "Cash Flow",
      "state": "draft",
      "publication_allowed": false,
      "review_required": true,
      "validation": "source-markup-only",
      "source": {
        "commit": "50febe9d891888988039a30d3260ee438db84b0f",
        "path": "app.html",
        "git_blob": "a9278b3e7815f0fae9c799d7a4a3834e642123d8",
        "line_start": 13181,
        "line_end": 13218,
        "anchors": [
          "Cash Flow Analyze",
          "INDIVIDUAL EXPENSE",
          "CURRENT ACCOUNT BALANCE",
          "Period Net Savings",
          "Avg Daily Spend uses Individual Expense only",
          "Open Budget"
        ]
      },
      "content": {
        "en": {
          "title": "Cash flow and selected period",
          "answer": "Cash Flow source separates period income, Individual Expense, Personal spending and live account balance. Its notes distinguish period savings from balance movements and state that Avg Daily Spend uses Individual Expense only. The Budget link is present; exact calculations and cloud synchronization require runtime checks."
        },
        "zh": {
          "title": "现金流与统计期间",
          "answer": "Cash Flow 源码区分期间收入、Individual Expense、Personal 消费及实时账户余额。说明文字区分期间储蓄与余额变动，并指出 Avg Daily Spend 仅使用 Individual Expense。源码包含 Budget 入口；实际计算和云端同步仍需验证。"
        },
        "my": {
          "title": "ငွေလည်ပတ်မှုနှင့် ရွေးထားသော ကာလ",
          "answer": "Cash Flow ကုဒ်တွင် ကာလအလိုက် ဝင်ငွေ၊ Individual Expense၊ Personal သုံးစွဲငွေနှင့် လက်ရှိအကောင့်လက်ကျန်ကို ခွဲထားသည်။ Avg Daily Spend တွင် Individual Expense ကိုသာ အသုံးပြုကြောင်း ဖော်ပြထားသည်။ Budget လင့်ခ် ပါဝင်သော်လည်း တွက်ချက်မှုနှင့် cloud ချိတ်ဆက်မှုကို လက်တွေ့စစ်ဆေးရန် လိုသည်။"
        }
      }
    },
    {
      "id": "market-reference",
      "category": "Exchange & Market",
      "state": "draft",
      "publication_allowed": false,
      "review_required": true,
      "validation": "source-markup-only",
      "source": {
        "commit": "50febe9d891888988039a30d3260ee438db84b0f",
        "path": "app.html",
        "git_blob": "a9278b3e7815f0fae9c799d7a4a3834e642123d8",
        "line_start": 11603,
        "line_end": 11603,
        "anchors": [
          "Daily reference rates",
          "Reference rates may differ from bank or local market rates",
          "Your saved accounting rates remain unchanged"
        ]
      },
      "content": {
        "en": {
          "title": "Reference versus saved exchange rates",
          "answer": "The Asia Market source distinguishes reference rates from saved accounting rates. It warns that reference rates can differ from bank or local market rates, especially MMK, and says saved accounting rates remain unchanged. This does not verify actual market freshness or availability."
        },
        "zh": {
          "title": "参考汇率与已保存汇率",
          "answer": "Asia Market 源码区分参考汇率与已保存记账汇率，提示参考汇率可能与银行或当地市场不同，尤其是 MMK，并说明已保存记账汇率保持不变。这不代表实际行情实时性或可用性已经验证。"
        },
        "my": {
          "title": "ကိုးကားငွေလဲနှုန်းနှင့် သိမ်းထားသောနှုန်း",
          "answer": "Asia Market ကုဒ်တွင် ကိုးကားနှုန်းနှင့် သိမ်းထားသော စာရင်းကိုင်နှုန်းကို ခွဲထားသည်။ အထူးသဖြင့် MMK တွင် ဘဏ်နှုန်း သို့မဟုတ် ဒေသဈေးကွက်နှုန်းနှင့် ကွာနိုင်ကြောင်း၊ သိမ်းထားသောနှုန်း မပြောင်းကြောင်း ဖော်ပြသည်။ လက်ရှိဈေးနှုန်း အသစ်ဖြစ်မှုကို အတည်မပြုရသေးပါ။"
        }
      }
    },
    {
      "id": "notifications-background",
      "category": "Email & Notifications",
      "state": "draft",
      "publication_allowed": false,
      "review_required": true,
      "validation": "source-markup-only",
      "source": {
        "commit": "50febe9d891888988039a30d3260ee438db84b0f",
        "path": "app.html",
        "git_blob": "a9278b3e7815f0fae9c799d7a4a3834e642123d8",
        "line_start": 24429,
        "line_end": 24436,
        "anchors": [
          "Fix notification permission",
          "Enable background alerts",
          "Add to Home Screen for alerts",
          "Background alerts unavailable"
        ]
      },
      "content": {
        "en": {
          "title": "Background alert availability",
          "answer": "The source has different controls for blocked permissions, repair, disabled alerts, iOS installation and unsupported devices. If background alerts are unavailable, the source disables that control. Actual delivery and permission behavior depend on device and browser and have not been tested."
        },
        "zh": {
          "title": "后台提醒可用性",
          "answer": "源码针对权限阻止、修复、未启用提醒、iOS 安装及设备不支持提供不同提示。设备不支持时会禁用相关控件。实际通知送达及权限行为依赖设备和浏览器，本轮未测试。"
        },
        "my": {
          "title": "နောက်ခံ အသိပေးချက် ရရှိနိုင်မှု",
          "answer": "ကုဒ်တွင် ခွင့်ပြုချက်ပိတ်ထားခြင်း၊ ပြုပြင်ခြင်း၊ အသိပေးချက် မဖွင့်ရသေးခြင်း၊ iOS ထည့်သွင်းခြင်းနှင့် မပံ့ပိုးသော စက်များအတွက် မတူညီသော ခလုတ်များ ပါဝင်သည်။ တကယ် အသိပေးချက် ရောက်ရှိမှုသည် စက်နှင့် ဘရောက်ဇာပေါ် မူတည်ပြီး မစမ်းသပ်ရသေးပါ။"
        }
      }
    },
    {
      "id": "notifications-privacy",
      "category": "Email & Notifications",
      "state": "draft",
      "publication_allowed": false,
      "review_required": true,
      "validation": "source-markup-only",
      "source": {
        "commit": "50febe9d891888988039a30d3260ee438db84b0f",
        "path": "privacy.html",
        "git_blob": "8098d5471abbedd9db4639584c4abd6279b635ca",
        "line_start": 126,
        "line_end": 126,
        "anchors": [
          "When enabled, the browser creates a Push subscription",
          "Lock-screen Push messages are intentionally limited to short summaries"
        ]
      },
      "content": {
        "en": {
          "title": "Push notification privacy",
          "answer": "The privacy policy says enabled Push creates a browser subscription and lock-screen messages are limited to short summaries; full transaction history, email addresses, user IDs and full account balances are not included in Push payloads. This is the policy statement, not a live payload audit."
        },
        "zh": {
          "title": "推送通知隐私",
          "answer": "隐私政策说明启用 Push 后浏览器会创建订阅，锁屏推送仅限简短摘要，不含完整交易历史、邮箱、用户 ID 或完整账户余额。这是政策内容，不是实际推送载荷验收。"
        },
        "my": {
          "title": "Push အသိပေးချက် ကိုယ်ရေးလုံခြုံမှု",
          "answer": "ကိုယ်ရေးလုံခြုံမှု မူဝါဒတွင် Push ဖွင့်ပါက ဘရောက်ဇာ subscription ဖန်တီးပြီး လော့ခ်မျက်နှာပြင် အသိပေးချက်များကို အကျဉ်းချုပ်သာ ပြသကြောင်း ဖော်ပြထားသည်။ ငွေစာရင်းမှတ်တမ်းအပြည့်၊ အီးမေးလ်၊ user ID နှင့် အကောင့်လက်ကျန်အပြည့် မပါဟု ဆိုထားသည်။ ဤသည်မှာ မူဝါဒဖော်ပြချက်သာ ဖြစ်သည်။"
        }
      }
    },
    {
      "id": "install-ios",
      "category": "Installation",
      "state": "draft",
      "publication_allowed": false,
      "review_required": true,
      "validation": "source-markup-only",
      "source": {
        "commit": "50febe9d891888988039a30d3260ee438db84b0f",
        "path": "app.html",
        "git_blob": "a9278b3e7815f0fae9c799d7a4a3834e642123d8",
        "line_start": 30544,
        "line_end": 30549,
        "anchors": [
          "Tap the Share icon",
          "Find Add to Home Screen",
          "Open as Web App if offered",
          "Open MMHVAULT from the home screen"
        ]
      },
      "content": {
        "en": {
          "title": "iPhone and iPad installation",
          "answer": "The built-in guide says to open the same address in Safari, tap Share, find Add to Home Screen, keep the MMHVAULT name, enable Open as Web App if offered, tap Add, and open the icon from the home screen. Device-specific behavior has not been tested here."
        },
        "zh": {
          "title": "iPhone 与 iPad 安装",
          "answer": "内置教程说明在 Safari 打开相同网址，点击分享，找到添加到主屏幕，保留 MMHVAULT 名称；如有作为网页 App 打开选项可开启，再点击添加，通过主屏幕图标打开。尚未执行实体设备验收。"
        },
        "my": {
          "title": "iPhone နှင့် iPad တွင် ထည့်သွင်းခြင်း",
          "answer": "ထည့်သွင်းနည်း လမ်းညွှန်အရ Safari တွင် တူညီသောလိပ်စာကို ဖွင့်ပြီး Share ကိုနှိပ်ပါ။ Add to Home Screen ကိုရွေးပါ။ MMHVAULT အမည်ကိုထား၍ Open as Web App ရှိပါက ဖွင့်ပါ၊ Add ကိုနှိပ်ပြီး ပင်မမျက်နှာပြင် အိုင်ကွန်မှ ဖွင့်ပါ။ စက်အစစ်တွင် မစမ်းသပ်ရသေးပါ။"
        }
      }
    },
    {
      "id": "install-android",
      "category": "Installation",
      "state": "draft",
      "publication_allowed": false,
      "review_required": true,
      "validation": "source-markup-only",
      "source": {
        "commit": "50febe9d891888988039a30d3260ee438db84b0f",
        "path": "app.html",
        "git_blob": "a9278b3e7815f0fae9c799d7a4a3834e642123d8",
        "line_start": 30550,
        "line_end": 30557,
        "anchors": [
          "Open the browser menu",
          "Choose Install or Add to Home screen, if available",
          "Confirm the installation or shortcut",
          "Open MMHVAULT using the new icon"
        ]
      },
      "content": {
        "en": {
          "title": "Android installation",
          "answer": "The built-in Android guide recommends using the full Chrome or Firefox browser when applicable, opening its menu, selecting Install or Add to Home screen if available, confirming the installation or shortcut, then opening the new icon. Availability varies by browser; this is a source-based draft."
        },
        "zh": {
          "title": "Android 安装",
          "answer": "Android 内置教程说明必要时使用完整 Chrome 或 Firefox 浏览器，打开浏览器菜单，选择可用的安装或添加到主屏幕选项，确认安装或快捷方式，再点击新图标。实际选项取决于浏览器，本篇为源码草稿。"
        },
        "my": {
          "title": "Android တွင် ထည့်သွင်းခြင်း",
          "answer": "Android လမ်းညွှန်အရ လိုအပ်လျှင် Chrome သို့မဟုတ် Firefox အက်ပ်အစစ်ကို သုံးပါ။ ဘရောက်ဇာမီနူးမှ Install သို့မဟုတ် Add to Home screen ရှိပါက ရွေးပြီး အတည်ပြုပါ။ အိုင်ကွန်အသစ်ဖြင့် ဖွင့်ပါ။ ရရှိနိုင်မှုသည် ဘရောက်ဇာပေါ် မူတည်ပြီး ဤစာသည် ကုဒ်အခြေခံ မူကြမ်းဖြစ်သည်။"
        }
      }
    }
  ]
}
$cs0108$,$cs0108${
  "schema_version": 1,
  "mode": "draft-only",
  "source_commit": "50febe9d891888988039a30d3260ee438db84b0f",
  "catalog_blob": "c15d5273f830b3baf5c90d69e0ba9698190b02e6",
  "catalog_sha256": "f3538e45a60599ea8b5b8bc4b63bb27b834446f67740a3593d36a94484e7cff7",
  "article_count": 24,
  "anchor_count": 98,
  "sources": [
    {
      "path": "app.html",
      "git_blob": "a9278b3e7815f0fae9c799d7a4a3834e642123d8",
      "bytes": 3926404,
      "sha256": "51e25ad71a89c023d4d0a18dc1597121e963181a119477033e31dc5c0e3c9d6a",
      "ranges": [
        {
          "id": "personal-transactions",
          "line_start": 11403,
          "line_end": 11423,
          "anchors": 5
        },
        {
          "id": "personal-history",
          "line_start": 11448,
          "line_end": 11455,
          "anchors": 4
        },
        {
          "id": "personal-budget",
          "line_start": 11082,
          "line_end": 11140,
          "anchors": 4
        },
        {
          "id": "personal-investment",
          "line_start": 11695,
          "line_end": 11710,
          "anchors": 6
        },
        {
          "id": "personal-analyze",
          "line_start": 11460,
          "line_end": 11469,
          "anchors": 7
        },
        {
          "id": "personal-report",
          "line_start": 33728,
          "line_end": 33728,
          "anchors": 2
        },
        {
          "id": "personal-future",
          "line_start": 11048,
          "line_end": 11048,
          "anchors": 2
        },
        {
          "id": "personal-accounts",
          "line_start": 13005,
          "line_end": 13028,
          "anchors": 3
        },
        {
          "id": "settings-profile",
          "line_start": 12847,
          "line_end": 12883,
          "anchors": 5
        },
        {
          "id": "cashflow-period",
          "line_start": 13181,
          "line_end": 13218,
          "anchors": 6
        },
        {
          "id": "market-reference",
          "line_start": 11603,
          "line_end": 11603,
          "anchors": 3
        },
        {
          "id": "notifications-background",
          "line_start": 24429,
          "line_end": 24436,
          "anchors": 4
        },
        {
          "id": "install-ios",
          "line_start": 30544,
          "line_end": 30549,
          "anchors": 4
        },
        {
          "id": "install-android",
          "line_start": 30550,
          "line_end": 30557,
          "anchors": 4
        }
      ]
    },
    {
      "path": "business.html",
      "git_blob": "dc0cab8d122b4ce68ef56e49bfb2e4ad54437b0c",
      "bytes": 771,
      "sha256": "4834b3871be8b1b55a403e3892a1cd29e6ed54237b499625beb672a335d5765e",
      "ranges": [
        {
          "id": "business-routing",
          "line_start": 1,
          "line_end": 2,
          "anchors": 3
        }
      ]
    },
    {
      "path": "business-legacy.html",
      "git_blob": "eb1ff3646f3bc67beba9495db9934866be8c27a6",
      "bytes": 329713,
      "sha256": "0d433f885a641f4483c63304384867c15bb5d4ec0073e1386dfb423a14b85a95",
      "ranges": [
        {
          "id": "business-orders",
          "line_start": 143,
          "line_end": 154,
          "anchors": 5
        },
        {
          "id": "business-stock",
          "line_start": 138,
          "line_end": 158,
          "anchors": 5
        },
        {
          "id": "business-money",
          "line_start": 165,
          "line_end": 174,
          "anchors": 5
        }
      ]
    },
    {
      "path": "business-v2/index.html",
      "git_blob": "83e94423df2035604582c9f2bb0f3ae98974f62c",
      "bytes": 16616,
      "sha256": "06e0710b68e93da88c199f0f7bc47dd203ce0743489221a66848b1f3b39ab9a7",
      "ranges": [
        {
          "id": "business-v2-concept",
          "line_start": 9,
          "line_end": 11,
          "anchors": 4
        }
      ]
    },
    {
      "path": "register/index.html",
      "git_blob": "c500207084e3dad6a880866a56f5f1f61a48423f",
      "bytes": 69707,
      "sha256": "064cfeded499a56e8f16040438e4b03eb2fdb5202edb4f9eff32f1e2e2d0b1bf",
      "ranges": [
        {
          "id": "access-registration",
          "line_start": 133,
          "line_end": 137,
          "anchors": 3
        }
      ]
    },
    {
      "path": "login.html",
      "git_blob": "ded86fd85675b6e5fd8d75b286b58e3a505ad3b8",
      "bytes": 146206,
      "sha256": "e5ac0b608cb3859ac2f1f073066d6baabe5612c3f634b6c9f85f44841df740bb",
      "ranges": [
        {
          "id": "access-email-recovery",
          "line_start": 306,
          "line_end": 312,
          "anchors": 4
        },
        {
          "id": "access-two-step",
          "line_start": 747,
          "line_end": 753,
          "anchors": 4
        }
      ]
    },
    {
      "path": "security.html",
      "git_blob": "40d185fdfa2fe760e19512eebb99d79a877831fe",
      "bytes": 64267,
      "sha256": "7c85fd6c426cd728e51e59cab923a7c03ad5867eeb3bb15b8e7364aab3062a9f",
      "ranges": [
        {
          "id": "security-boundary",
          "line_start": 126,
          "line_end": 126,
          "anchors": 4
        }
      ]
    },
    {
      "path": "privacy.html",
      "git_blob": "8098d5471abbedd9db4639584c4abd6279b635ca",
      "bytes": 64926,
      "sha256": "74ae4b636c60224463dab76ae6dc46deac6a78c542d92985a04f4428b303f06a",
      "ranges": [
        {
          "id": "notifications-privacy",
          "line_start": 126,
          "line_end": 126,
          "anchors": 2
        }
      ]
    }
  ]
}
$cs0108$);
DO $$DECLARE p cs_v0108_fixture.payload%ROWTYPE; e jsonb; c jsonb;
BEGIN
 SELECT * INTO STRICT p FROM cs_v0108_fixture.payload WHERE id=1;
 PERFORM cs_v0108_fixture.expect(octet_length(convert_to(p.catalog,'UTF8'))=49888,'catalog byte count');
 PERFORM cs_v0108_fixture.expect(encode(sha256(convert_to(p.catalog,'UTF8')),'hex')='f3538e45a60599ea8b5b8bc4b63bb27b834446f67740a3593d36a94484e7cff7','catalog pin');
 PERFORM cs_v0108_fixture.expect(encode(sha256(convert_to(p.evidence,'UTF8')),'hex')='ae356fd8251a9d2958d03e4114c21a977cb30a60d61af32292ff8ff9c9e96d30','evidence pin');
 e:=p.evidence::jsonb;c:=p.catalog::jsonb;
 PERFORM cs_v0108_fixture.expect(e->>'source_commit'='50febe9d891888988039a30d3260ee438db84b0f' AND c->>'source_commit'=e->>'source_commit' AND e->>'catalog_sha256'='f3538e45a60599ea8b5b8bc4b63bb27b834446f67740a3593d36a94484e7cff7' AND e->>'mode'='draft-only' AND c->>'mode'='draft-only' AND e->>'schema_version'='1' AND c->>'schema_version'='1','release and draft policy');
 PERFORM cs_v0108_fixture.expect(jsonb_array_length(e->'sources')=8 AND jsonb_array_length(c->'articles')=24,'payload counts');
 INSERT INTO cs_v0108_fixture.source SELECT s->>'path',s->>'git_blob',s->>'sha256',(s->>'bytes')::bigint,s->'ranges' FROM jsonb_array_elements(e->'sources') s;
 PERFORM cs_v0108_fixture.expect((SELECT count(*) FROM cs_v0108_fixture.source)=8 AND (SELECT sum(jsonb_array_length(ranges)) FROM cs_v0108_fixture.source)=24 AND (SELECT sum((x->>'anchors')::int) FROM cs_v0108_fixture.source CROSS JOIN LATERAL jsonb_array_elements(ranges) x)=98,'source range and anchor counts');
END$$;
INSERT INTO cs_v0108_fixture.state VALUES(1,'50febe9d891888988039a30d3260ee438db84b0f',1,0);
INSERT INTO cs_v0108_fixture.actor VALUES('a','admin',1,true),('b','staff',1,true),('c','member',1,true),('d','admin',1,false);
INSERT INTO cs_v0108_fixture.session VALUES
 ('ok','a',1,2,true,clock_timestamp()+interval '1 hour'),('staff','b',1,2,true,clock_timestamp()+interval '1 hour'),('member','c',1,2,true,clock_timestamp()+interval '1 hour'),('low','a',1,1,true,clock_timestamp()+interval '1 hour'),('old','a',0,2,true,clock_timestamp()+interval '1 hour'),('expired','a',1,2,true,clock_timestamp()-interval '1 second'),('revoked','a',1,2,false,clock_timestamp()+interval '1 hour'),('disabled','d',1,2,true,clock_timestamp()+interval '1 hour');
-- Fixture-only simulated sessions; never expose this function as an RPC.
CREATE FUNCTION cs_v0108_fixture.import_drafts(p_session text,p_raw text,p_generation bigint,p_revision bigint,p_confirm boolean,p_inject text DEFAULT NULL) RETURNS text
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE who text; st cs_v0108_fixture.state%ROWTYPE; d jsonb; a jsonb; z jsonb; src cs_v0108_fixture.source%ROWTYPE; n int:=0; prior cs_v0108_fixture.receipt%ROWTYPE;
 pin constant text:='f3538e45a60599ea8b5b8bc4b63bb27b834446f67740a3593d36a94484e7cff7';
BEGIN
 IF p_confirm IS DISTINCT FROM true OR p_generation IS NULL OR p_revision IS NULL OR p_revision<0 OR p_raw IS NULL OR octet_length(convert_to(p_raw,'UTF8'))<>49888 OR p_inject IS NOT NULL AND p_inject NOT IN('second','audit') THEN RETURN 'invalid'; END IF;
 SELECT a.id INTO who FROM cs_v0108_fixture.actor a JOIN cs_v0108_fixture.session s ON s.actor_id=a.id WHERE s.id=p_session AND a.active AND s.active AND a.role='admin' AND s.aal=2 AND s.epoch=a.epoch AND s.expires_at>clock_timestamp() FOR SHARE OF a,s;
 IF who IS NULL THEN RETURN 'denied'; END IF;
 SELECT * INTO STRICT st FROM cs_v0108_fixture.state WHERE id=1 FOR UPDATE;
 IF st.generation<>1 OR p_generation<>st.generation OR st.release_id<>'50febe9d891888988039a30d3260ee438db84b0f' THEN RETURN 'source-stale'; END IF;
 IF st.revision<>p_revision THEN RETURN 'conflict'; END IF;
 IF encode(sha256(convert_to(p_raw,'UTF8')),'hex')<>pin THEN RETURN 'catalog-digest'; END IF;
 d:=p_raw::jsonb;
 IF EXISTS(SELECT 1 FROM cs_v0108_fixture.retired) THEN RETURN 'source-retired'; END IF;
 SELECT * INTO prior FROM cs_v0108_fixture.receipt WHERE digest=pin;
 IF FOUND THEN
  IF prior.generation<>st.generation OR prior.article_count<>24 THEN RETURN 'receipt-conflict'; END IF;
  RETURN 'duplicate';
 END IF;
 FOR a IN SELECT value FROM jsonb_array_elements(d->'articles') LOOP
  SELECT * INTO STRICT src FROM cs_v0108_fixture.source WHERE path=a->'source'->>'path';
  SELECT value INTO STRICT z FROM jsonb_array_elements(src.ranges) WHERE value->>'id'=a->>'id';
  IF (a->>'state'='draft' AND a->'publication_allowed'='false'::jsonb AND a->'review_required'='true'::jsonb AND a->'source'->>'commit'=st.release_id AND a->'source'->>'git_blob'=src.blob AND a->'source'->'line_start'=z->'line_start' AND a->'source'->'line_end'=z->'line_end' AND jsonb_array_length(a->'source'->'anchors')=(z->>'anchors')::int AND (SELECT count(*) FROM jsonb_object_keys(a->'content'))=3 AND NOT EXISTS(SELECT 1 FROM unnest(ARRAY['en','zh','my']) l(lang) WHERE jsonb_typeof(a->'content'->l.lang->'title') IS DISTINCT FROM 'string' OR jsonb_typeof(a->'content'->l.lang->'answer') IS DISTINCT FROM 'string' OR nullif(btrim(a->'content'->l.lang->>'title'),'') IS NULL OR nullif(btrim(a->'content'->l.lang->>'answer'),'') IS NULL)) IS DISTINCT FROM true THEN RAISE EXCEPTION 'article-policy'; END IF;
  n:=n+1;
  IF p_inject='second' AND n=2 THEN RAISE SQLSTATE 'P1081' USING MESSAGE='injected second insert'; END IF;
  INSERT INTO cs_v0108_fixture.draft VALUES(a->>'id',a->>'category',a->'content',src.path,src.fingerprint,a->'source',st.generation,who,'draft',false,true);
 END LOOP;
 IF n<>24 THEN RAISE EXCEPTION 'article count mismatch'; END IF;
 INSERT INTO cs_v0108_fixture.receipt VALUES(pin,st.generation,n,who);
 UPDATE cs_v0108_fixture.state SET revision=revision+1 WHERE id=1;
 IF p_inject='audit' THEN RAISE SQLSTATE 'P1081' USING MESSAGE='injected audit failure'; END IF;
 INSERT INTO cs_v0108_fixture.audit VALUES(st.revision+1,pin,who,'draft-import',n);
 RETURN 'saved-drafts';
EXCEPTION WHEN SQLSTATE 'P1081' THEN RETURN 'injected';
END$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cs_v0108_fixture FROM PUBLIC,anon,authenticated,service_role;
DO $$DECLARE raw text; v text; denied_id text; role_id text; fp text;
BEGIN
 SELECT catalog INTO STRICT raw FROM cs_v0108_fixture.payload WHERE id=1;
 FOREACH denied_id IN ARRAY ARRAY['unknown','staff','member','low','old','expired','revoked','disabled'] LOOP
  PERFORM cs_v0108_fixture.expect(cs_v0108_fixture.import_drafts(denied_id,raw,1,0,true)='denied','session denial '||denied_id);
 END LOOP;
 PERFORM cs_v0108_fixture.expect(cs_v0108_fixture.import_drafts('ok',raw,1,0,false)='invalid','confirmation required');
 PERFORM cs_v0108_fixture.expect(cs_v0108_fixture.import_drafts('ok',raw,1,NULL,true)='invalid','null revision');
 PERFORM cs_v0108_fixture.expect(cs_v0108_fixture.import_drafts('ok',raw,2,0,true)='source-stale','generation mismatch');
 PERFORM cs_v0108_fixture.expect(cs_v0108_fixture.import_drafts('ok',raw,1,1,true)='conflict','revision mismatch');
 PERFORM cs_v0108_fixture.expect(cs_v0108_fixture.import_drafts('ok',raw||' ',1,0,true)='invalid','length tamper');
 PERFORM cs_v0108_fixture.expect(cs_v0108_fixture.import_drafts('ok',' '||substr(raw,2),1,0,true)='catalog-digest','same-length byte tamper');
 PERFORM cs_v0108_fixture.expect(cs_v0108_fixture.import_drafts('ok',raw,1,0,true,'second')='injected','second insert injected');
 PERFORM cs_v0108_fixture.expect((SELECT count(*) FROM cs_v0108_fixture.draft)=0 AND (SELECT count(*) FROM cs_v0108_fixture.receipt)=0 AND (SELECT count(*) FROM cs_v0108_fixture.audit)=0 AND (SELECT revision FROM cs_v0108_fixture.state)=0,'second insert full rollback');
 PERFORM cs_v0108_fixture.expect(cs_v0108_fixture.import_drafts('ok',raw,1,0,true,'audit')='injected','audit failure injected');
 PERFORM cs_v0108_fixture.expect((SELECT count(*) FROM cs_v0108_fixture.draft)=0 AND (SELECT count(*) FROM cs_v0108_fixture.receipt)=0 AND (SELECT count(*) FROM cs_v0108_fixture.audit)=0 AND (SELECT revision FROM cs_v0108_fixture.state)=0,'audit full rollback');
 PERFORM cs_v0108_fixture.expect(cs_v0108_fixture.import_drafts('ok',raw,1,0,true)='saved-drafts','real-format draft import');
 PERFORM cs_v0108_fixture.expect((SELECT count(*) FROM cs_v0108_fixture.draft)=24,'24 draft rows');
 PERFORM cs_v0108_fixture.expect((SELECT count(*) FROM cs_v0108_fixture.draft CROSS JOIN LATERAL jsonb_each(body) t WHERE jsonb_typeof(t.value->'title')='string' AND jsonb_typeof(t.value->'answer')='string')=72,'72 title-answer pairs');
 PERFORM cs_v0108_fixture.expect((SELECT count(*) FROM cs_v0108_fixture.draft WHERE state='draft' AND NOT publication_allowed AND review_required)=24,'all unpublished');
 PERFORM cs_v0108_fixture.expect((SELECT count(DISTINCT source_fingerprint) FROM cs_v0108_fixture.draft)=8,'eight bound fingerprints');
 PERFORM cs_v0108_fixture.expect((SELECT sum(jsonb_array_length(source_ref->'anchors')) FROM cs_v0108_fixture.draft)=98,'98 retained anchors');
 PERFORM cs_v0108_fixture.expect((SELECT count(*) FROM cs_v0108_fixture.receipt)=1 AND (SELECT count(*) FROM cs_v0108_fixture.audit)=1 AND (SELECT revision FROM cs_v0108_fixture.state)=1,'atomic receipt audit revision');
 PERFORM cs_v0108_fixture.expect(cs_v0108_fixture.import_drafts('ok',raw,1,1,true)='duplicate','idempotent retry');
 PERFORM cs_v0108_fixture.expect(cs_v0108_fixture.import_drafts('ok',raw,1,0,true)='conflict','stale retry');
 PERFORM cs_v0108_fixture.expect((SELECT count(*) FROM cs_v0108_fixture.draft)=24 AND (SELECT count(*) FROM cs_v0108_fixture.audit)=1,'retry no extra writes');
 BEGIN
  UPDATE cs_v0108_fixture.draft SET publication_allowed=true WHERE id='personal-transactions';
  RAISE EXCEPTION 'immutable guard failed';
 EXCEPTION WHEN SQLSTATE 'P1082' THEN PERFORM cs_v0108_fixture.expect(true,'draft immutability'); END;
 -- Retire one fingerprint with same state lock as import; test-only owner action.
 PERFORM 1 FROM cs_v0108_fixture.state WHERE id=1 FOR UPDATE;
 SELECT fingerprint INTO STRICT fp FROM cs_v0108_fixture.source WHERE path='app.html';
 INSERT INTO cs_v0108_fixture.retired VALUES(fp);
 UPDATE cs_v0108_fixture.state SET revision=revision+1 WHERE id=1;
 PERFORM cs_v0108_fixture.expect(cs_v0108_fixture.import_drafts('ok',raw,1,2,true)='source-retired','retirement blocks duplicate');
 PERFORM cs_v0108_fixture.expect((SELECT count(*) FROM cs_v0108_fixture.draft)=24,'retired history retained');
 UPDATE cs_v0108_fixture.state SET generation=2 WHERE id=1;
 PERFORM cs_v0108_fixture.expect(cs_v0108_fixture.import_drafts('ok',raw,1,2,true)='source-stale','old generation denied');
 PERFORM cs_v0108_fixture.expect(cs_v0108_fixture.import_drafts('ok',raw,2,2,true)='source-stale','new generation not enrolled');
 FOREACH role_id IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
  PERFORM cs_v0108_fixture.expect(NOT has_schema_privilege(role_id,'cs_v0108_fixture','USAGE') AND NOT has_table_privilege(role_id,'cs_v0108_fixture.draft','SELECT') AND NOT has_function_privilege(role_id,'cs_v0108_fixture.import_drafts(text,text,bigint,bigint,boolean,text)','EXECUTE'),'no fixture access '||role_id);
 END LOOP;
 PERFORM cs_v0108_fixture.expect((SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='cs_v0108_fixture' AND c.relkind='r' AND c.relrowsecurity)=9,'nine RLS enabled tables');
END$$;
ROLLBACK;
SELECT to_regnamespace('cs_v0108_fixture') IS NULL AS fixture_removed;
