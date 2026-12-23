from datetime import datetime, timezone
import pytest
from investment.data import cn_live_scanner as live


def row(symbol='sh600519', **changes):
    return dict(symbol=symbol, name='测试股份', trade='10.25', amount=900000000,
                mktcap=2000000, nmc=1000000, per=12, pb=1.2,
                changepercent=2, turnoverratio=1.5, **changes)


def test_provider_units_and_missing_factors():
    result=live.normalize(row())
    assert result['market_cap']==20000000000
    assert result['float_market_cap']==10000000000
    assert result['amount']==900000000
    assert result['price']==10.25 and result['market']=='CN'
    assert 'volume_ratio' not in result and 'change_60d' not in result


@pytest.mark.parametrize('changes',[{'symbol':'sh688001'}, {'symbol':'bj920001'},
    {'name':'*ST测试'}, {'name':'测试退'}, {'trade':'NaN'}, {'trade':True},
    {'amount':0}, {'mktcap':'Infinity'}])
def test_ineligible_or_invalid_quotes_are_excluded(changes):
    original=row();original.update(changes)
    assert live.normalize(original) is None


def quote(symbol='sh600519',price='10.250',date='2026-09-30',clock='15:00:00'):
    parts=['测试']+['0']*32
    parts[3]=price;parts[30]=date;parts[31]=clock
    return 'var hq_str_'+symbol+'="'+','.join(parts)+'";'


def test_quote_date_is_native_and_price_is_paired():
    data=live.quote_times(quote(),[live.normalize(row())],now=datetime(2026,10,5,tzinfo=timezone.utc))
    assert data=={'sh600519':'2026-09-30T15:00:00+08:00'}
    assert live.quote_times(quote(price='10.260'),[live.normalize(row())],now=datetime(2026,10,5,tzinfo=timezone.utc))=={}


@pytest.mark.parametrize('date,clock',[('2026-10-06','15:00:00'),('2026-02-30','15:00:00'),('2026-09-30','25:00:00'),('2026-08-01','15:00:00')])
def test_future_invalid_or_over_seven_day_dates_rejected(date,clock):
    assert live.quote_times(quote(date=date,clock=clock),[live.normalize(row())],now=datetime(2026,10,5,tzinfo=timezone.utc))=={}


def test_primary_scanner_result_preserved(monkeypatch):
    expected={'rows':[],'source':'primary'}
    monkeypatch.setattr(live.base,'scan_cn_market',lambda:expected)
    assert live.scan_cn_market() is expected


def test_primary_generation_clock_is_not_used_as_quote_clock(monkeypatch):
    payload={'rows':[{'ticker':'sh600519','price':10}], 'source':'provider scan',
             'generated_at':'2026-10-05T00:00:00Z'}
    monkeypatch.setattr(live.base,'scan_cn_market',lambda:payload)
    assert live.scan_cn_market()['rows'][0]['quote_as_of'] is None


def test_failed_primary_requires_complete_dated_universe(monkeypatch):
    monkeypatch.setattr(live.base,'scan_cn_market',lambda:(_ for _ in ()).throw(RuntimeError('offline')))
    monkeypatch.setattr(live,'scan_sina_market',lambda:{'rows':[row()]})
    with pytest.raises(RuntimeError): live.scan_cn_market()


def test_native_saved_snapshot_expires_without_relabeling(tmp_path):
    import json
    codes=[f'sh{prefix}{i:03d}' for prefix in ('600','601','603') for i in range(1000)][:2500]
    payload={'rows':[{'ticker':code,'market':'CN','name':'示例股份','price':10,
                     'amount':10000,'market_cap':20000,'quote_as_of':'2026-09-30T15:00:00+08:00'} for code in codes],
             'generated_at':'2026-09-30T15:00:00+08:00','source':'actual Sina capture'}
    path=tmp_path/'snapshot.json';path.write_text(json.dumps(payload),encoding='utf-8')
    result=live.read_saved_snapshot(path,now=datetime(2026,10,5,tzinfo=timezone.utc))
    assert result['generated_at']==payload['generated_at'] and result['cached']
    assert result['rows']==payload['rows']
    reopened = live.read_saved_snapshot(path,now=datetime(2026,10,8,tzinfo=timezone.utc))
    assert reopened['rows'] == payload['rows']
    assert reopened['generated_at'] == payload['generated_at']
    assert reopened['stale'] is True
    with pytest.raises(ValueError):live.read_saved_snapshot(path,now=datetime(2026,10,16,tzinfo=timezone.utc))


def test_native_quote_survives_holiday_but_keeps_age_guards():
    rows = [live.normalize(row())]
    now = datetime(2026,10,8,tzinfo=timezone.utc)
    assert live.quote_times(quote(), rows, now=now) == {'sh600519':'2026-09-30T15:00:00+08:00'}
    assert live.quote_times(quote(date='2026-09-21'), rows, now=now) == {}
    assert live.quote_times(quote(date='2026-10-09'), rows, now=now) == {}
    assert live.quote_times(quote(date='2027-09-30'), rows, now=datetime(2027,10,8,tzinfo=timezone.utc)) == {}


def test_missing_saved_snapshot_cannot_fabricate_success(tmp_path):
    with pytest.raises(OSError):live.read_saved_snapshot(tmp_path/'absent.json')


def test_transient_network_failure_retries_without_waiting_in_test(monkeypatch):
    calls = []
    response = type('Response', (), {'raise_for_status': lambda self: None})()
    def get(*args, **kwargs):
        calls.append(kwargs)
        if len(calls) < 3:
            raise live.requests.Timeout('temporary outage')
        return response
    monkeypatch.setattr(live.requests, 'get', get)
    monkeypatch.setattr(live.time, 'sleep', lambda _: None)
    assert live._get('https://example.invalid') is response
    assert len(calls) == 3


def test_network_retries_are_bounded_and_client_errors_not_retried(monkeypatch):
    calls = []
    monkeypatch.setattr(live.time, 'sleep', lambda _: None)
    def get(*args, **kwargs):
        calls.append(1)
        raise live.requests.Timeout('offline')
    monkeypatch.setattr(live.requests, 'get', get)
    with pytest.raises(live.requests.Timeout):
        live._get('https://example.invalid')
    assert len(calls) == 3
    calls.clear()
    response = live.requests.Response()
    response.status_code = 403
    def forbidden(*args, **kwargs):
        calls.append(1)
        raise live.requests.HTTPError(response=response)
    monkeypatch.setattr(live.requests, 'get', forbidden)
    with pytest.raises(live.requests.HTTPError):
        live._get('https://example.invalid')
    assert len(calls) == 1


def test_tencent_fallback_uses_new_quotes_not_old_snapshot_values(monkeypatch, tmp_path):
    import json
    source = tmp_path/'catalog.json'
    source.write_text(json.dumps({'rows': [{'ticker': 'sh600519', 'price': 999}]}))
    fields = [''] * 54
    for i, value in {1:'示例股份', 3:'10', 30:'20261015150000', 37:'100', 38:'1', 45:'20', 46:'2', 53:'10'}.items():
        fields[i] = value
    response = type('Response', (), {'text': 'v_sh600519="' + '~'.join(fields) + '";'})()
    monkeypatch.setattr(live, '_get', lambda *a, **k: response)
    monkeypatch.setattr(live, 'MINIMUM', 1)
    result = live.scan_tencent_market(source, now=datetime(2026,10,15,8,tzinfo=timezone.utc))
    assert result['rows'][0]['price'] == 10
    assert result['rows'][0]['market_cap'] == 2e9
    assert result['rows'][0]['amount'] == 1e6
    assert result['generated_at'] == '2026-10-15T15:00:00+08:00'


def test_latest_close_respects_holidays_and_morning():
    assert live.latest_close(datetime.fromisoformat('2026-10-08T14:59:59+08:00')).isoformat() == '2026-09-30T15:00:00+08:00'
    assert live.latest_close(datetime.fromisoformat('2026-10-08T07:00:00Z')).isoformat() == '2026-10-08T15:00:00+08:00'


def test_dated_backup_beats_new_file_with_old_quotes(monkeypatch):
    now = datetime.fromisoformat('2026-12-23T20:00:00+08:00')
    old, new = '2026-12-22T15:00:00+08:00', '2026-12-23T15:00:00+08:00'
    def snapshot(stamp):
        return {'source': 'test', 'generated_at': now.isoformat(), 'rows': [
            {'ticker': str(i), 'quote_as_of': stamp} for i in range(2500)]}
    primary = snapshot(old)
    primary['rows'][0]['quote_as_of'] = new
    backup = snapshot(new)
    monkeypatch.setattr(live, 'read_saved_snapshot', lambda: backup)
    result = live._resolve_snapshot(primary, now)
    assert result['generated_at'] == new and not result['stale']
    assert len(result['rows']) == 2500
    monkeypatch.setattr(live, 'read_saved_snapshot', lambda: None)
    monkeypatch.setattr(live, 'restore_snapshot', lambda _: None)
    monkeypatch.setattr(live, 'scan_tencent_market', lambda: snapshot(new))
    monkeypatch.setattr(live, 'remember_snapshot', lambda *args: None)
    assert not live._resolve_snapshot(primary, now)['stale']
    monkeypatch.setattr(live, 'scan_tencent_market', lambda: None)
    monkeypatch.setattr(live, 'scan_sina_market', lambda: None)
    primary['generated_at'] = old
    result = live._resolve_snapshot(primary, now)
    assert result['stale'] and result['generated_at'] == old and '过期' in result['source']


def test_history_keeps_each_native_timestamp(monkeypatch):
    stamp = '2026-12-23T15:00:01+08:00'
    monkeypatch.setattr(live.base, '_stock_returns', lambda ticker, cutoff: {'cutoff': cutoff})
    rows = live.base.enrich_stock_history([{'ticker': 'sh600519', 'quote_as_of': stamp},
                                          {'ticker': 'sh600000'}], as_of='2026-12-23T20:00:00+08:00')
    assert rows[0]['quote_as_of'] == rows[0]['cutoff'] == stamp
    assert rows[1]['quote_as_of'] is None
