from decimal import Decimal as D

LOAN = {
    "name": "Home loan",
    "category": "home",
    "lender_name": "Test Bank",
    "original_principal": "100000.00",
    "config": {
        "annual_rate": "12",
        "tenure_months": 12,
        "repayment_start_date": "2025-02-01",
        "accrual_basis": "monthly",
        "processing_fee": "500",
    },
    "disbursements": [{"disbursement_date": "2025-01-01", "amount": "100000.00"}],
}


def make_loan(client, **overrides):
    body = {**LOAN, **overrides}
    r = client.post("/loans", body)
    assert r.status_code == 201, r.text
    return r.json()


def pay(client, loan_id, date, amount, headers=None, **kw):
    return client.post("/transactions", {"loan_id": loan_id, "txn_date": date, "txn_type": kw.pop("txn_type", "emi"),
                                         "amount": amount, **kw}, headers=headers)


def test_requires_auth(client):
    assert client.get("/loans").status_code == 401


def test_create_loan_and_metrics(client):
    client.register()
    loan = make_loan(client)
    m = loan["metrics"]
    assert m["scheduled_emi"] == "8884.88"  # 1L at 12% for 12 months
    assert m["outstanding_principal"] == "100000.00"
    assert m["fees_paid"] == "500.00"
    assert loan["status"] == "active"
    assert m["overdue_count"] == 12  # nothing paid yet, all due dates are in the past


def test_validation_errors(client):
    client.register()
    bad = {**LOAN, "config": {**LOAN["config"], "annual_rate": "150"}}
    r = client.post("/loans", bad)
    assert r.status_code == 422 and "annual_rate" in r.json()["detail"]
    bad = {**LOAN, "disbursements": [{"disbursement_date": "2025-01-01", "amount": "200000"}]}
    assert client.post("/loans", bad).status_code == 422
    bad = {**LOAN, "config": {**LOAN["config"], "repayment_start_date": "2024-12-01"}}
    assert client.post("/loans", bad).status_code == 422


def test_payment_auto_split_and_ledger_derived_balance(client):
    client.register()
    loan = make_loan(client)
    r = pay(client, loan["id"], "2025-02-01", "8884.88")
    assert r.status_code == 201, r.text
    t = r.json()
    assert t["interest_component"] == "1000.00"
    assert t["principal_component"] == "7884.88"
    assert t["principal_after"] == "92115.12"
    assert t["verification"] == "estimated"
    detail = client.get(f"/loans/{loan['id']}").json()
    assert detail["metrics"]["outstanding_principal"] == "92115.12"


def test_manual_verified_split(client):
    client.register()
    loan = make_loan(client)
    r = pay(client, loan["id"], "2025-02-01", "8884.88", allocation_mode="manual",
            principal_component="7880.00", interest_component="1004.88", fees_component="0")
    t = r.json()
    assert t["verification"] == "verified"
    assert t["interest_adjustment"] == "4.88"
    bad = pay(client, loan["id"], "2025-03-01", "100", allocation_mode="manual",
              principal_component="50", interest_component="10", fees_component="0")
    assert bad.status_code == 422


def test_future_date_rejected(client):
    client.register()
    loan = make_loan(client)
    assert pay(client, loan["id"], "2999-01-01", "100").status_code == 422


def test_idempotency_and_duplicate_detection(client):
    client.register()
    loan = make_loan(client)
    h = {"Idempotency-Key": "abc-123"}
    r1 = pay(client, loan["id"], "2025-02-01", "8884.88", headers=h)
    r2 = pay(client, loan["id"], "2025-02-01", "8884.88", headers=h)
    assert r1.status_code == 201 and r2.status_code == 200
    assert r1.json()["id"] == r2.json()["id"]
    r3 = pay(client, loan["id"], "2025-02-01", "8884.88")
    assert r3.status_code == 409
    assert r3.json()["detail"]["code"] == "possible_duplicate"
    r4 = pay(client, loan["id"], "2025-02-01", "8884.88", allow_duplicate=True)
    assert r4.status_code == 201


def test_edit_and_reverse_recalculate_with_audit(client):
    client.register()
    loan = make_loan(client)
    t1 = pay(client, loan["id"], "2025-02-01", "8884.88").json()
    t2 = pay(client, loan["id"], "2025-03-01", "8884.88").json()
    assert t2["principal_before"] == "92115.12"

    body = {"txn_date": "2025-02-01", "txn_type": "emi", "amount": "10000.00", "expected_version": 1}
    r = client.put(f"/transactions/{t1['id']}", body)
    assert r.status_code == 200 and r.json()["version"] == 2
    t2_after = client.get(f"/transactions/{t2['id']}").json()
    assert t2_after["principal_before"] == "91000.00"  # recalculated from the edit

    stale = client.put(f"/transactions/{t1['id']}", body)
    assert stale.status_code == 409

    r = client.post(f"/transactions/{t1['id']}/reverse", {"reason": "entered twice"})
    assert r.json()["status"] == "reversed"
    t2_after = client.get(f"/transactions/{t2['id']}").json()
    assert t2_after["principal_before"] == "100000.00"

    history = client.get(f"/transactions/{t1['id']}/history").json()
    assert [h["action"] for h in history] == ["create", "update", "reverse"]
    assert history[1]["before"]["amount"] == "8884.88"


def test_preview_does_not_save(client):
    client.register()
    loan = make_loan(client)
    r = client.post("/transactions/preview", {"loan_id": loan["id"], "txn_date": "2025-02-01",
                                              "txn_type": "emi", "amount": "500"})
    p = r.json()
    assert p["interest_component"] == "500.00"
    assert "insufficient_for_interest" in p["warnings"]
    assert client.get("/transactions").json()["total"] == 0


def test_user_isolation(client):
    client.register("alice@example.com")
    loan = make_loan(client)
    t = pay(client, loan["id"], "2025-02-01", "8884.88").json()
    client.post("/auth/logout")
    client.register("mallory@example.com")
    assert client.get(f"/loans/{loan['id']}").status_code == 404
    assert client.get(f"/transactions/{t['id']}").status_code == 404
    assert client.get("/loans").json() == []
    assert client.get("/transactions").json()["total"] == 0
    assert pay(client, loan["id"], "2025-03-01", "100").status_code == 404
    assert client.post(f"/transactions/{t['id']}/reverse", {"reason": "nope"}).status_code == 404
    assert client.delete(f"/loans/{loan['id']}").status_code == 404


def test_full_repayment_closes_loan(client):
    client.register()
    loan = make_loan(client)
    sched = client.get(f"/loans/{loan['id']}/schedule").json()
    instalments = [r for r in sched["plan"]["rows"] if r["kind"] == "instalment"]
    assert len(instalments) == 12
    # 23 months unpaid: arrears interest makes today's projection longer than the plan.
    assert len(sched["projected"]) > 12
    for row in instalments:
        assert pay(client, loan["id"], row["date"], row["payment"]).status_code == 201
    d = client.get(f"/loans/{loan['id']}").json()
    assert d["status"] == "closed"
    assert d["metrics"]["outstanding_principal"] == "0.00"
    assert d["metrics"]["progress_percent"] == "100.0"
    assert d["metrics"]["overdue_count"] == 0


def test_transactions_list_filters_and_search(client):
    client.register()
    loan = make_loan(client)
    pay(client, loan["id"], "2025-02-01", "8884.88", reference="UTR-001")
    pay(client, loan["id"], "2025-03-01", "20000", txn_type="lump_sum_prepayment", reference="PREPAY")
    assert client.get("/transactions?q=PREPAY").json()["total"] == 1
    assert client.get("/transactions?txn_type=emi").json()["total"] == 1
    r = client.get("/transactions?sort=amount&order=asc").json()
    assert [i["amount"] for i in r["items"]] == ["8884.88", "20000.00"]
    assert client.get("/transactions?date_from=2025-02-15").json()["total"] == 1


def test_imported_loan_opening_balance(client):
    client.register()
    body = {**LOAN, "disbursements": [], "config": {
        **LOAN["config"], "opening_balance_date": "2025-06-01", "opening_principal": "50000",
        "opening_unpaid_interest": "120", "opening_principal_repaid": "50000", "opening_interest_paid": "3000",
        "emi_amount": "8884.88"}}
    loan = make_loan(client, **body)
    assert loan["metrics"]["outstanding_principal"] == "50000.00"
    assert loan["metrics"]["principal_repaid"] == "50000.00"
    assert loan["metrics"]["progress_percent"] == "50.0"
    t = pay(client, loan["id"], "2025-07-01", "8884.88").json()
    assert D(t["interest_component"]) == D("120") + D("500")  # carried + one month at 1% on 50k


def test_rate_change_disbursement_and_charge(client):
    client.register()
    loan = make_loan(client, original_principal="150000.00")
    lid = loan["id"]
    assert client.post(f"/loans/{lid}/rates", {"effective_date": "2025-01-16", "annual_rate": "13.5"}).status_code == 201
    assert client.post(f"/loans/{lid}/rates", {"effective_date": "2025-01-16", "annual_rate": "14"}).status_code == 409
    assert client.post(f"/loans/{lid}/disbursements", {"disbursement_date": "2025-01-20", "amount": "60000"}).status_code == 422
    assert client.post(f"/loans/{lid}/disbursements", {"disbursement_date": "2025-01-20", "amount": "50000"}).status_code == 201
    c = client.post(f"/loans/{lid}/charges", {"charge_date": "2025-01-25", "kind": "penalty", "amount": "300"}).json()
    d = client.get(f"/loans/{lid}").json()
    assert d["config"]["rate_type"] == "floating"
    assert d["metrics"]["current_rate"] == "13.5"
    assert d["metrics"]["fees_due"] == "300.00"
    client.post(f"/loans/{lid}/charges/{c['id']}/reverse")
    assert client.get(f"/loans/{lid}").json()["metrics"]["fees_due"] == "0.00"
    audit = client.get(f"/loans/{lid}/audit").json()
    assert {"create", "reverse"} <= {a["action"] for a in audit}


def test_archive_and_delete(client):
    client.register()
    loan = make_loan(client)
    client.post(f"/loans/{loan['id']}/archive")
    assert client.get("/loans").json() == []
    assert len(client.get("/loans?include_archived=true").json()) == 1
    assert client.delete(f"/loans/{loan['id']}").status_code == 204
    assert client.get(f"/loans/{loan['id']}").status_code == 404
