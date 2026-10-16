"""
Generates synthetic ("dummy") credit/financial data standing in for
Amex test data, and computes a risk score for each user using a
weighted-sum formula based on standard credit risk factors
(payment history, utilization, credit history length, credit mix,
new inquiries).

Formula: (FICO score calculation)
risk_score_raw = 0.35 * payment_history_score
               + 0.30 * utilization_score
               + 0.15 * history_length_score
               + 0.10 * credit_mix_score
               + 0.10 * inquiries_score

risk_score = 300 + risk_score_raw * (850 - 300)
{The risk score is then scaled to the FICO range (300-850)}

"""

import numpy as np
import pandas as pd

np.random.seed(42)

N_USERS = 100

# 100 fake users for testing purposes
def generate_dummy_data(n=N_USERS):
    data = {
        "user_id": [f"user_{i:03d}" for i in range(1, n + 1)], # synthetic ID
        "account_age_months": np.random.randint(3, 180, size=n), # age of the account in months
        "credit_limit": np.random.choice(
            [500, 1000, 2000, 3000, 5000, 7500, 10000], size=n # credit limit options
            #students will have a smaller credit limit options because they are just starting their credit history
            # higher credit limit can positively impact credit score because it doesn't allow major fluctuations to affect the score as dramatically 
            # closing card = negatively impacts credit score
            # if you close a card, the credit limit is decreasing

        ),
        # consider the demographics of the customer (late teens to late twenties, countries, income ?)
        # how many accounts they have
        # current standing of the accounts of customers
        "current_balance": None,  # filled below, depends on limit (current balance on the account)
        "on_time_payments": np.random.randint(0, 60, size=n), # number of payments made on time
        "late_payments": np.random.randint(0, 10, size=n), # number of late payments
        "num_open_accounts": np.random.randint(1, 8, size=n), # number of open credit accounts
        "hard_inquiries_last_12mo": np.random.randint(0, 6, size=n), # number of hard inquiries in the last 12 months
        "avg_monthly_spend": np.random.randint(50, 1500, size=n), # average monthly spending on the account
        "annual_fee": np.random.choice([0, 0, 0, 95, 150, 250, 550], size=n), # annual fee for the account
        "apr": np.round(np.random.uniform(14.99, 29.99, size=n), 2), # annual percentage rate for the account
        "rewards_rate": np.random.choice([1, 1.5, 2, 2.5, 3], size=n), # rewards rate for the account    
    
        "age": np.random.randint(18, 30, size=n),
        "country": np.random.choice(["US", "India", "China", "Canada", "Mexico", "UK"], size=n, p=[.6,.1,.1,.08,.06,.06]),
        "annual_income": np.random.choice([0, 8000, 15000, 25000, 40000], size=n),
        "num_cards": np.random.randint(1, 4, size=n),
        "account_status": np.random.choice(["good", "good", "good", "past_due", "over_limit"], size=n),
        "autopay_on": np.random.choice([True, False], size=n),
        "subscriptions_monthly": np.random.randint(0, 120, size=n),
    
    
    
    }

    df = pd.DataFrame(data)

    # current_balance as a random fraction of credit_limit (drives utilization)
    df["current_balance"] = (
        df["credit_limit"] * np.random.uniform(0.0, 1.1, size=n)
    ).round(2)

    return df

# Normalizes a series to a 0-1 scale, optionally inverting it (higher raw value -> lower score if invert=True)
def normalize(series, invert=False): # Scale a series to 0-1. If invert=True, higher raw value -> lower score.
    """Scale a series to 0-1. If invert=True, higher raw value -> lower score."""
    min_v, max_v = series.min(), series.max()
    if max_v == min_v:
        norm = pd.Series([0.5] * len(series), index=series.index)
    else:
        norm = (series - min_v) / (max_v - min_v)
    return 1 - norm if invert else norm


# Computes a risk score for each user based on various credit factors (FICO style factors)
def compute_risk_score(df): # Compute a risk score for each user based on various credit factors
    df = df.copy()

    # 1. Payment history score: fraction of payments that were on time
    total_payments = df["on_time_payments"] + df["late_payments"]
    df["payment_history_score"] = np.where(
        total_payments > 0, df["on_time_payments"] / total_payments, 0.5
    )

    # 2. Utilization ratio: balance / limit, capped at 1.0, then inverted
    #    (lower utilization = better)
    df["utilization_ratio"] = (df["current_balance"] / df["credit_limit"]).clip(
        0, 1.5
    )
    df["utilization_score"] = 1 - df["utilization_ratio"].clip(0, 1)

    # 3. Credit history length: normalized account age
    df["history_length_score"] = normalize(df["account_age_months"])

    # 4. Credit mix: normalized number of open accounts
    df["credit_mix_score"] = normalize(df["num_open_accounts"])

    # 5. New credit inquiries: normalized and inverted
    #    (more recent inquiries = worse)
    df["inquiries_score"] = normalize(
        df["hard_inquiries_last_12mo"], invert=True
    )

    # Weighted sum -> mirrors public FICO factor weighting
    weights = {
        "payment_history_score": 0.35,
        "utilization_score": 0.30,
        "history_length_score": 0.15,
        "credit_mix_score": 0.10,
        "inquiries_score": 0.10,
    }

    # Compute the weighted risk score for each user
    df["risk_score_raw"] = sum(
        df[col] * w for col, w in weights.items()
    )

    # Scale into a familiar 300-850 credit-score-like range
    df["risk_score"] = (300 + df["risk_score_raw"] * (850 - 300)).round(0)

    # Sub-scores on a 300-850 scale
    for name, col in {
        "payment_score": "payment_history_score",
        "utilization_score_300_850": "utilization_score",
        "history_score": "history_length_score",
    }.items():
        df[name] = (300 + df[col] * 550).round(0)

    # Overall tier
    df["risk_tier"] = pd.cut(
        df["risk_score"], bins=[0, 579, 669, 739, 799, 850],
        labels=["Poor", "Fair", "Good", "Very Good", "Excellent"],
    )

    # Student-friendly "spending health": spend vs income and fee drag
    df["fee_burden"] = (df["annual_fee"] + df["subscriptions_monthly"] * 12) / df["annual_income"].replace(0, np.nan)
    df["overspend_flag"] = df["avg_monthly_spend"] * 12 > df["annual_income"].replace(0, np.nan)

    # Default risk probability (0-1), simple logistic on raw score
    df["default_risk"] = (1 / (1 + np.exp((df["risk_score"] - 600) / 60))).round(3)

    return df, weights


# Main block to generate dummy data and compute risk scores for demonstration
if __name__ == "__main__":
    raw_df = generate_dummy_data()
    scored_df = compute_risk_score(raw_df)[0]

    raw_df.to_csv("dummy_amex_data.csv", index=False)
    scored_df.to_csv("dummy_amex_data_with_risk_scores.csv", index=False)

    print("Sample rows with computed risk score:\n")
    cols_to_show = [
        "user_id",
        "account_age_months",
        "current_balance",
        "credit_limit",
        "utilization_ratio",
        "on_time_payments",
        "late_payments",
        "hard_inquiries_last_12mo",
        "risk_score",
    ]
    print(scored_df[cols_to_show].head(20).to_string(index=False))



    ## mid term agenda:
    #work on the frontend and show how it works
    #create a UI first and then transfer it into the app
    #first do a browser view and then the app
    #focus on making the UI intuitive and user-friendly
    # work with the voice integration?? (final presentation)