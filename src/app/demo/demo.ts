import {Component} from '@angular/core';
import {RouterLink, RouterLinkActive, RouterOutlet} from '@angular/router';

@Component({
  selector: 'demo',
  templateUrl: './demo.html',
  styleUrls: ['./demo.css'],
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive
  ]
})
export class DemoComponent  {

}
