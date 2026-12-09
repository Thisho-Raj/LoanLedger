import io
import json

from .test_loans_ledger import LOAN, make_loan, pay


def test_simulator_is_read_only_until_applied(client):
    client.register()
    loan = make_loan(client, original_principal="1000000.00", config={
        **LOAN["config"], "annual_rate": "10", "tenure_months": 240, "repayment_start_date": "2027-01-01"})
    lid = loan["id"]
    before = client.get(f"/loans/{lid}").json()
    r = client.post(f"/loans/{lid}/simulate", {"lump_sums": [{"date": "2028-01-01", "amount": "100000"}]})
    assert r.status_code == 200, r.text
    s = r.json()
    assert float(s["interest_saved"]) > 0
    assert s["months_saved"] > 0
    assert client.get(f"/loans/{lid}").json()["metrics"] == before["metrics"]

    r = client.post(f"/loans/{lid}/simulate", {"target_tenure_months": 120})
    new_emi = r.json()["scenario"]["emi"]
    assert float(new_emi) > float(before["metrics"]["scheduled_emi"])
    assert client.post(f"/loans/{lid}/simulate/apply", {"emi_amount": new_emi}).status_code == 422  # needs confirm
    r = client.post(f"/loans/{lid}/simulate/apply", {"emi_amount": new_emi, "confirm": True})
    assert r.json()["metrics"]["scheduled_emi"] == new_emi


def test_calculator(client):
    client.register()
    r = client.post("/calculator/emi", {"principal": "1000000", "annual_rate": "10", "tenure_months": 240}).json()
    assert r["emi"] == "9650.22"
    assert len(r["schedule"]) == 240
    r = client.post("/calculator/tenure", {"principal": "100000", "annual_rate": "12", "payment": "8884.88"}).json()
    assert r["instalments"] == 12
    r = client.post("/calculator/tenure", {"principal": "100000", "annual_rate": "12", "payment": "500"})
    assert r.status_code == 422
    r = client.post("/calculator/affordability", {"payment": "8884.88", "annual_rate": "12", "tenure_months": 12}).json()
    assert r["principal"] == "100000.01"
    r = client.post("/calculator/interest", {"principal": "10000", "annual_rate": "5", "years": "3"}).json()
    assert r["simple_interest"] == "1500.00" and r["compound_interest"] == "1576.25"
    assert r["effective_rates"]["monthly"] == "5.1162"


def test_dashboard_and_analytics(client):
    client.register()
    loan = make_loan(client)
    pay(client, loan["id"], "2025-02-01", "8884.88")
    d = client.get("/dashboard").json()
    assert d["active_count"] == 1
    assert d["totals"]["principal_repaid"] == "7884.88"
    assert d["totals"]["interest_paid"] == "1000.00"
    assert any(u["status"] == "overdue" for u in d["upcoming"])
    a = client.get("/analytics").json()
    assert a["monthly"][0]["period"] == "2025-02"
    assert a["balance"][0]["month"] == "2025-01"
    assert a["actual_vs_planned"][0]["planned"] == "8884.88"


def test_reports_json_csv_pdf(client):
    client.register()
    loan = make_loan(client, name="=HYPERLINK(evil)")
    pay(client, loan["id"], "2025-02-01", "8884.88", reference="=cmd")
    keys = [r["key"] for r in client.get("/reports").json()]
    for key in keys:
        r = client.get(f"/reports/{key}")
        assert r.status_code == 200, key
    r = client.get("/reports/annual_summary?year_basis=financial").json()
    assert r["rows"][0]["period"] == "FY 2024-25"
    csv_text = client.get("/reports/payment_history?format=csv").text
    assert "'=HYPERLINK(evil)" in csv_text and "'=cmd" in csv_text  # formula injection neutralised
    pdf = client.get("/reports/monthly_summary?format=pdf")
    assert pdf.headers["content-type"] == "application/pdf" and pdf.content[:4] == b"%PDF"
    assert client.get("/reports/nope").status_code == 404


def test_notifications(client):
    client.register()
    make_loan(client)
    n = client.get("/notifications").json()
    assert n["unread"] > 0
    assert any(i["kind"] == "overdue" for i in n["items"])
    again = client.get("/notifications").json()
    assert len(again["items"]) == len(n["items"])  # deduplicated
    client.post("/notifications/read-all")
    assert client.get("/notifications").json()["unread"] == 0


def test_preferences(client):
    client.register()
    p = client.get("/preferences").json()
    assert p["currency"] == "INR" and p["locale"] == "en-IN"
    r = client.put("/preferences", {**p, "currency": "USD", "theme": "dark", "reminder_days_before": 7})
    assert r.json()["currency"] == "USD"
    assert client.put("/preferences", {**p, "currency": "usd"}).status_code == 422


def test_export_restore_roundtrip_and_delete(client):
    client.register()
    loan = make_loan(client)
    pay(client, loan["id"], "2025-02-01", "8884.88", reference="UTR-1")
    t = pay(client, loan["id"], "2025-03-01", "100").json()
    client.post(f"/transactions/{t['id']}/reverse", {"reason": "mistake"})
    before = client.get(f"/loans/{loan['id']}").json()["metrics"]
    backup = client.get("/account/export")
    assert backup.status_code == 200
    data = backup.json()
    assert data["format"] == "loanledger-backup" and len(data["loans"]) == 1

    files = {"file": ("b.json", io.BytesIO(backup.content), "application/json")}
    assert client.post("/account/import", files=files).status_code == 428  # must confirm
    files = {"file": ("b.json", io.BytesIO(backup.content), "application/json")}
    r = client.post("/account/import", files=files, headers={"X-Confirm-Replace": "yes"})
    assert r.json()["restored_loans"] == 1
    restored = client.get("/loans").json()
    assert len(restored) == 1
    after = client.get(f"/loans/{restored[0]['id']}").json()["metrics"]
    assert after["outstanding_principal"] == before["outstanding_principal"]
    assert client.get("/transactions?status=all").json()["total"] == 2

    bad = {"file": ("b.json", io.BytesIO(json.dumps({"format": "x"}).encode()), "application/json")}
    assert client.post("/account/import", files=bad, headers={"X-Confirm-Replace": "yes"}).status_code == 422

    assert client.post("/account/delete", {"password": "wrong", "confirm": "DELETE"}).status_code == 400
    assert client.post("/account/delete", {"password": "Secure-pass-123", "confirm": "DELETE"}).status_code == 204
    assert client.get("/auth/me").status_code == 401
