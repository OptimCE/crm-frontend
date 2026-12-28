import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { of } from 'rxjs';
import { vi } from 'vitest';

import { MyEnergyTile } from './my-energy-tile';
import { ActiveCommunityStore } from '../../../../../core/services/active-community.store';
import { MeService } from '../../../../../shared/services/me.service';
import { ApiResponse } from '../../../../../core/dtos/api.response';
import { MePartialMeterDTO } from '../../../../../shared/dtos/me.dtos';
import { MeterDataStatus } from '../../../../../shared/types/meter.types';

function meter(EAN: string, meter_number: string | null): MePartialMeterDTO {
  return {
    EAN,
    meter_number,
    address: null,
    status: MeterDataStatus.ACTIVE,
    community: { id: 1, name: 'Community', logo_url: null },
  } as unknown as MePartialMeterDTO;
}

describe('MyEnergyTile', () => {
  let fixture: ComponentFixture<MyEnergyTile>;

  beforeEach(async () => {
    const meService = {
      getMeters: vi
        .fn()
        .mockReturnValue(
          of(
            new ApiResponse([
              meter('541448000000000001', null),
              meter('541448000000000002', 'M-2'),
            ]),
          ),
        ),
      getMeterConsumptions: vi.fn().mockReturnValue(
        of(
          new ApiResponse({
            EAN: 'x',
            timestamps: [],
            gross: [2],
            net: [],
            shared: [1],
            inj_gross: [],
            inj_net: [],
            inj_shared: [],
          }),
        ),
      ),
    };
    await TestBed.configureTestingModule({
      imports: [MyEnergyTile, TranslateModule.forRoot()],
      providers: [
        provideRouter([]),
        { provide: MeService, useValue: meService },
        { provide: ActiveCommunityStore, useValue: { ensureLoaded: () => of({ id: 1 }) } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(MyEnergyTile);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it('names a meter by its number, and by its EAN when it has none yet', () => {
    const links = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll(
        '[data-testid="my-energy-tile__link--meter"]',
      ),
    ).map((link) => link.textContent?.trim());

    expect(links).toEqual(['541448000000000001', 'M-2']);
  });
});
